' Task de rede: login (M3U / Xtream Codes), categorias, streams e séries.
sub init()
    m.top.functionName = "ExecRequest"
end sub

sub ExecRequest()
    req = m.top.request
    c = req.creds
    res = { ok: false, error: "", seq: req.seq }

    if req.cmd = "device"
        ut = CreateObject("roUrlTransfer")
        txt = HttpGet(ApiBase() + "/api/device?mac=" + ut.Escape(req.mac) + "&key=" + req.key, 20000)
        j = invalid
        if txt <> invalid then j = ParseJson(txt)
        if m.lastCode = 200 and type(j) = "roAssociativeArray" and type(j.playlists) = "roArray"
            res.ok = true
            res.data = j.playlists
            SavePanelFlags(j)
        else if type(j) = "roAssociativeArray" and j.error <> invalid
            res.error = S(j.error)
        else
            res.error = "Sem conexão com o servidor. Tentando novamente..."
        end if

    else if req.cmd = "login"
        LoginXtream(c, res)

    else if req.cmd = "conns"
        ' telas em uso x limite da conta (aviso quando o vídeo falha)
        j = HttpJson(XtBase(c))
        if type(j) = "roAssociativeArray" and type(j.user_info) = "roAssociativeArray"
            ui = j.user_info
            res.ok = true
            res.data = { active: Val(S(ui.active_cons)), max: Val(S(ui.max_connections)) }
        end if

    else if req.cmd = "backup_put"
        body = FormatJson({ mac: req.mac, key: req.key, data: req.data, model: req.model })
        txt = HttpPostJson(ApiBase() + "/api/backup", body, 20000)
        res.ok = (m.lastCode = 200)
        if not res.ok then res.error = "Falha ao enviar backup (" + m.lastCode.ToStr() + ")"

    else if req.cmd = "abertura"
        ' abertura/resumo/créditos do episódio (TheIntroDB, guardado no site)
        ut = CreateObject("roUrlTransfer")
        txt = HttpGet(ApiBase() + "/api/abertura?mac=" + ut.Escape(req.mac) + "&key=" + req.key + "&title=" + ut.Escape(req.title) + "&s=" + ut.Escape(req.s) + "&e=" + ut.Escape(req.e) + "&dur=" + S(req.dur), 15000)
        j = invalid
        if txt <> invalid and m.lastCode = 200 then j = ParseJson(txt)
        if type(j) = "roAssociativeArray"
            res.ok = true
            res.data = j
        else
            res.error = "site respondeu " + S(m.lastCode)
        end if

    else if req.cmd = "meta"
        ut = CreateObject("roUrlTransfer")
        extra = ""
        if req.season <> invalid then extra = "&season=" + S(req.season)
        txt = HttpGet(ApiBase() + "/api/meta?mac=" + ut.Escape(req.mac) + "&key=" + req.key + "&type=" + req.kind + "&title=" + ut.Escape(req.title) + extra, 15000)
        j = invalid
        if txt <> invalid and m.lastCode = 200 then j = ParseJson(txt)
        if type(j) = "roAssociativeArray" and j.found = true
            res.ok = true
            res.data = j
        end if

    else if req.cmd = "tela"
        ' telas simultâneas: pega/renova/solta a vaga desta TV na conta (o site conta as telas do NexoTV)
        res.op = req.op
        txt = HttpPostJson(ApiBase() + "/api/tela", FormatJson({ mac: req.mac, key: req.key, sid: req.sid, op: req.op, pid: req.pid, t: req.t }), 10000)
        j = invalid
        if txt <> invalid then j = ParseJson(txt)
        if m.lastCode = 200 and type(j) = "roAssociativeArray"
            res.ok = true
            res.data = { negado: (j.ok = false), msg: S(j.error) }
        end if

    else if req.cmd = "status"
        HttpPostJson(ApiBase() + "/api/status", FormatJson({ mac: req.mac, key: req.key, screen: req.screen, playing: req.playing, version: req.version }), 10000)
        res.ok = (m.lastCode = 200)

    else if req.cmd = "diag"
        HttpPostJson(ApiBase() + "/api/diag", FormatJson({ mac: req.mac, key: req.key, events: req.events }), 15000)
        res.ok = (m.lastCode = 200)

    else if req.cmd = "backup_get"
        ut = CreateObject("roUrlTransfer")
        txt = HttpGet(ApiBase() + "/api/backup?mac=" + ut.Escape(req.mac) + "&key=" + req.key, 20000)
        j = invalid
        if txt <> invalid and m.lastCode = 200 then j = ParseJson(txt)
        if type(j) = "roAssociativeArray"
            res.ok = true
            res.data = j.restore
        end if

    else if req.cmd = "vodinfo"
        j = HttpJson(XtBase(c) + "&action=get_vod_info&vod_id=" + S(req.vodId))
        if type(j) = "roAssociativeArray" and type(j.info) = "roAssociativeArray"
            i = j.info
            backdrop = ""
            if type(i.backdrop_path) = "roArray" and i.backdrop_path.Count() > 0 then backdrop = S(i.backdrop_path[0])
            res.data = { plot: S(i.plot), year: Left(S(i.releasedate), 4), duration: S(i.duration), rating: S(i.rating), genre: S(i.genre), cast: S(i.cast), director: S(i.director), poster: S(i.movie_image), backdrop: backdrop }
            res.ok = true
        else
            res.error = "Sem detalhes."
        end if

    else if req.cmd = "epg"
        j = HttpJson(XtBase(c) + "&action=get_simple_data_table&stream_id=" + S(req.streamId))
        if type(j) = "roAssociativeArray" and type(j.epg_listings) = "roArray"
            nowS = CreateObject("roDateTime").AsSeconds()
            items = []
            for each l in j.epg_listings
                st = S(l.start_timestamp).ToInt()
                en = S(l.stop_timestamp).ToInt()
                if en > nowS - 6 * 3600 and st < nowS + 14 * 3600 and en > st
                    items.Push({ t: B64Text(S(l.title)), d: B64Text(S(l.description)), s: st, e: en })
                end if
            end for
            items.SortBy("s")
            if items.Count() > 60 then items = SliceArr(items, 0, 60)
            res.data = items
            res.ok = items.Count() > 0
        end if
        if not res.ok then res.error = "Programação indisponível para este canal."

    else if req.cmd = "seriesinfo"
        j = HttpJson(XtBase(c) + "&action=get_series_info&series_id=" + S(req.seriesId))
        if type(j) = "roAssociativeArray"
            m.top.content = BuildEpisodes(j, c)
            info = j.info
            if type(info) <> "roAssociativeArray" then info = {}
            res.data = { title: S(info.name), plot: S(info.plot), cover: S(info.cover), genre: S(info.genre), year: Left(S(info.releaseDate), 4) }
            res.ok = true
        else
            res.error = "Falha ao carregar a série."
        end if
    end if

    m.top.response = res
end sub

' ---------- Login ----------
sub LoginXtream(c as Object, res as Object)
    j = HttpJson(XtBase(c))
    if type(j) <> "roAssociativeArray"
        res.error = "Servidor não respondeu. Verifique o DNS."
        return
    end if
    ui = j.user_info
    if type(ui) <> "roAssociativeArray" or S(ui.auth) <> "1"
        res.error = "Usuário ou senha inválidos."
        return
    end if
    status = LCase(S(ui.status))
    if status <> "" and status <> "active"
        res.error = "Conta inativa ou expirada (" + S(ui.status) + ")."
        return
    end if
    res.ok = true
    res.data = { username: S(ui.username), exp: S(ui.exp_date), maxCon: S(ui.max_connections) }
end sub

' ---------- Xtream ----------
function XtBase(c as Object) as String
    ut = CreateObject("roUrlTransfer")
    return c.dns + "/player_api.php?username=" + ut.Escape(c.user) + "&password=" + ut.Escape(c.pass)
end function

function BuildEpisodes(j as Object, c as Object) as Object
    root = CreateObject("roSGNode", "ContentNode")
    eps = j.episodes
    if type(eps) <> "roAssociativeArray" then return root
    nums = []
    for each k in eps.Keys()
        nums.Push(k.ToInt())
    end for
    nums.Sort()
    for each num in nums
        list = eps[num.ToStr()]
        if type(list) = "roArray" and list.Count() > 0
            season = root.CreateChild("ContentNode")
            season.title = "Temporada " + num.ToStr()
            season.id = num.ToStr()
            for each e in list
                ext = S(e.container_extension)
                if ext = "" then ext = "mp4"
                it = season.CreateChild("ContentNode")
                it.shortDescriptionLine2 = "episode"
                it.id = S(e.id)
                t = S(e.title)
                rx = CreateObject("roRegex", "^.*S\d+\s*E\d+\s*-\s*", "i")
                if rx.IsMatch(t) then t = rx.Replace(t, "")
                if t = "" then t = "Episódio " + S(e.episode_num)
                it.title = "E" + S(e.episode_num) + "  ·  " + t
                it.addFields({ epNum: S(e.episode_num), epName: t, epPlot: "" })
                it.url = c.dns + "/series/" + c.user + "/" + c.pass + "/" + it.id + "." + ext
                it.streamFormat = FormatFor("x." + ext)
                if type(e.info) = "roAssociativeArray"
                    it.HDPosterUrl = S(e.info.movie_image)
                    it.Length = S(e.info.duration_secs).ToInt()
                    it.epPlot = S(e.info.plot)
                end if
            end for
        end if
    end for
    return root
end function

' ---------- HTTP ----------
function HttpGet(url as String, timeoutMs as Integer) as Dynamic
    ut = CreateObject("roUrlTransfer")
    port = CreateObject("roMessagePort")
    ut.SetMessagePort(port)
    ut.SetUrl(url)
    ut.SetCertificatesFile("common:/certs/ca-bundle.crt")
    ut.InitClientCertificates()
    ut.EnableEncodings(true)
    ut.RetainBodyOnError(true)
    m.lastCode = 0
    ut.AddHeader("User-Agent", "NexoTV/1.0 (Roku)")
    if not ut.AsyncGetToString() then return invalid
    msg = wait(timeoutMs, port)
    if type(msg) = "roUrlEvent"
        m.lastCode = msg.GetResponseCode()
        if m.lastCode = 200 or Left(url, Len(ApiBase())) = ApiBase() then return msg.GetString()
        return invalid
    end if
    ut.AsyncCancel()
    return invalid
end function

function HttpPostJson(url as String, body as String, timeoutMs as Integer) as Dynamic
    ut = CreateObject("roUrlTransfer")
    port = CreateObject("roMessagePort")
    ut.SetMessagePort(port)
    ut.SetUrl(url)
    ut.SetCertificatesFile("common:/certs/ca-bundle.crt")
    ut.InitClientCertificates()
    ut.RetainBodyOnError(true)
    ut.SetRequest("POST")
    ut.AddHeader("Content-Type", "application/json")
    ut.AddHeader("User-Agent", "NexoTV/1.0 (Roku)")
    m.lastCode = 0
    if not ut.AsyncPostFromString(body) then return invalid
    msg = wait(timeoutMs, port)
    if type(msg) = "roUrlEvent"
        m.lastCode = msg.GetResponseCode()
        return msg.GetString()
    end if
    ut.AsyncCancel()
    return invalid
end function

function HttpJson(url as String) as Dynamic
    txt = HttpGet(url, 30000)
    if txt = invalid or txt = "" then return invalid
    return ParseJson(txt)
end function

function SliceArr(a as Object, start as Integer, count as Integer) as Object
    out = []
    for i = start to start + count - 1
        if i < a.Count() then out.Push(a[i])
    end for
    return out
end function

' Bloqueios definidos no painel do site: conteúdo adulto (aparelho) e categorias de canais (por lista)
sub SavePanelFlags(j as Object)
    adult = "0"
    if j.bloqueioAdulto = true then adult = "1"
    if GetPref("panel_adult", "0") <> adult then SetPref("panel_adult", adult)
    ' chave: id da lista (canais), "id|vod" (filmes) e "id|series" (séries) — inclui as ocultas só neste aparelho
    mp = {}
    for each p in j.playlists
        for each par in [[p.bloqueios, ""], [p.bloqueiosVod, "|vod"], [p.bloqueiosSeries, "|series"]]
            if type(par[0]) = "roArray" and par[0].Count() > 0
                ids = []
                for each b in par[0]
                    ids.Push(S(b))
                end for
                mp[S(p.id) + par[1]] = ids.Join(",")
            end if
        end for
    end for
    txt = FormatJson(mp)
    if GetPref("catblock", "{}") <> txt then SetPref("catblock", txt)
    ' canais ocultados no painel (fora do ar): podem ser muitos, então vão para arquivo (não cabem no registro)
    oc = {}
    for each p in j.playlists
        if type(p.ocultos) = "roArray" and p.ocultos.Count() > 0
            ids = []
            for each x in p.ocultos
                ids.Push(S(x))
            end for
            oc[S(p.id)] = ids
        end if
    end for
    otxt = FormatJson(oc)
    if ReadAsciiFile(OCULTOS_PATH()) <> otxt
        DeleteFile(OCULTOS_PATH())
        WriteAsciiFile(OCULTOS_PATH(), otxt)
    end if
end sub
