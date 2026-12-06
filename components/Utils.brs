' ---------- Conversão / strings ----------
function S(v as Dynamic) as String
    if v = invalid then return ""
    if GetInterface(v, "ifToStr") <> invalid then return v.ToStr()
    return ""
end function

function NormalizeUrl(u as String, stripSlash as Boolean) as String
    u = u.Trim()
    if u = "" then return u
    l = LCase(u)
    if Left(l, 7) <> "http://" and Left(l, 8) <> "https://" then u = "http://" + u
    if stripSlash
        while Right(u, 1) = "/"
            u = Left(u, Len(u) - 1)
        end while
    end if
    return u
end function

function FormatFor(url as String) as String
    u = LCase(url)
    q = Instr(1, u, "?")
    if q > 0 then u = Left(u, q - 1)
    if Right(u, 4) = ".mp4" or Right(u, 4) = ".m4v" or Right(u, 4) = ".mov" then return "mp4"
    if Right(u, 4) = ".mkv" then return "mkv"
    if Right(u, 4) = ".mpd" then return "dash"
    if Right(u, 4) = ".mp3" then return "mp3"
    return "hls"
end function

' ---------- Servidor / identidade do dispositivo ----------
function ApiBase() as String
    return "https://nexotv.farias.app.br"
end function

' Simulador local (tools/simulador): o build do simulador troca o retorno por "http://localhost:PORT/proxy/".
' Na TV real fica vazio e MediaUrl() devolve a URL sem mudanças.
function MediaProxy() as String
    return ""
end function

function MediaUrl(u as String) as String
    p = MediaProxy()
    if p = "" or Left(u, 4) <> "http" or Instr(1, u, "//localhost") > 0 then return u
    return p + u
end function

function DeviceHash(salt as String) as String
    di = CreateObject("roDeviceInfo")
    ba = CreateObject("roByteArray")
    ba.FromAsciiString(di.GetChannelClientId() + "|" + salt)
    d = CreateObject("roEVPDigest")
    d.Setup("sha256")
    return UCase(d.Process(ba))
end function

' MAC virtual estável (derivado do ID do dispositivo; a Roku não expõe o MAC real)
function GetDeviceMac() as String
    ' semente antiga mantida de propósito: trocar mudaria o MAC/senha e a TV perderia o cadastro
    h = DeviceHash("playtv-mac")
    parts = []
    for i = 0 to 5
        parts.Push(Mid(h, i * 2 + 1, 2))
    end for
    return parts.Join(":")
end function

' Senha de 6 dígitos estável (sobrevive a reinstalação)
function GetDeviceKey() as String
    b = CreateObject("roByteArray")
    b.FromHexString(DeviceHash("playtv-key"))
    n = (b[0] * 65536 + b[1] * 256 + b[2]) mod 900000
    return (n + 100000).ToStr()
end function

function LoadLastPlaylist() as Integer
    sec = CreateObject("roRegistrySection", "nexotv")
    if not sec.Exists("last") then return 0
    return sec.Read("last").ToInt()
end function

sub SaveLastPlaylist(id as Integer)
    sec = CreateObject("roRegistrySection", "nexotv")
    sec.Write("last", id.ToStr())
    sec.Flush()
end sub

sub SaveLastPlaylistData(p as Object)
    sec = CreateObject("roRegistrySection", "nexotv")
    sec.Write("last", S(p.id))
    sec.Write("last_data", FormatJson(p))
    sec.Flush()
end sub

function LoadLastPlaylistData() as Dynamic
    sec = CreateObject("roRegistrySection", "nexotv")
    if not sec.Exists("last_data") then return invalid
    j = ParseJson(sec.Read("last_data"))
    if type(j) = "roAssociativeArray" and j.type <> invalid then return j
    return invalid
end function

function PlaylistToCreds(p as Object) as Object
    if p.type = "m3u"
        ' Link get.php de servidor Xtream: usa a API (bem mais leve que baixar a lista inteira)
        xt = M3UToXtream(S(p.url))
        if xt <> invalid
            xt.id = p.id : xt.name = p.name : xt.fallbackUrl = p.url
            return xt
        end if
        return { mode: "m3u", url: p.url, id: p.id, name: p.name }
    end if
    return { mode: "xtream", dns: p.dns, user: p.user, pass: p.pass, id: p.id, name: p.name }
end function

function QueryParam(url as String, name as String) as String
    for each sep in ["?", "&"]
        key = sep + name + "="
        i = Instr(1, LCase(url), LCase(key))
        if i > 0
            st = i + Len(key)
            en = Instr(st, url, "&")
            if en = 0 then en = Len(url) + 1
            return UrlDecode(Mid(url, st, en - st))
        end if
    end for
    return ""
end function

' Decodifica %XX e + sem roUrlTransfer (que não pode ser criado na tela principal na Roku real)
function UrlDecode(txt as String) as String
    txt = txt.Replace("+", " ")
    if Instr(1, txt, "%") = 0 then return txt
    ba = CreateObject("roByteArray")
    i = 1
    n = Len(txt)
    while i <= n
        ch = Mid(txt, i, 1)
        if ch = "%" and i + 2 <= n
            ba.Push(Val(Mid(txt, i + 1, 2), 16))
            i = i + 3
        else
            ba.Push(Asc(ch))
            i = i + 1
        end if
    end while
    return ba.ToAsciiString()
end function

function M3UToXtream(url as String) as Dynamic
    user = QueryParam(url, "username")
    pass = QueryParam(url, "password")
    if user = "" or pass = "" then return invalid
    ' get.php: o servidor é tudo antes de /get.php
    g = Instr(1, LCase(url), "/get.php")
    if g > 0 then return { mode: "xtream", dns: Left(url, g - 1), user: user, pass: pass }
    ' outros formatos: DNS = esquema + servidor (+ porta), ex.: http://servidor.com:8080
    i = Instr(1, url, "://")
    if i = 0 then return invalid
    j = Instr(i + 3, url, "/")
    q = Instr(i + 3, url, "?")
    if j = 0 or (q > 0 and q < j) then j = q
    if j = 0 then return invalid
    return { mode: "xtream", dns: Left(url, j - 1), user: user, pass: pass }
end function

' Versão do app (muda a cada pacote que corrige travamentos de abertura)
function AppBuild() as String
    return "2026113003" ' APP_BUILD (o build.sh troca a cada versão)
end function

' ---------- Tasks (somente render thread) ----------
function RunTask(req as Object, cb as String) as Object
    t = CreateObject("roSGNode", "ApiTask")
    req.creds = m.global.creds
    t.request = req
    t.observeField("response", cb)
    t.control = "RUN"
    return t
end function

sub Navigate(nav as Object)
    m.top.navigate = nav
end sub

function TwoDigits(n as Integer) as String
    if n < 10 then return "0" + n.ToStr()
    return n.ToStr()
end function

function ClockText() as String
    dt = CreateObject("roDateTime")
    dt.ToLocalTime()
    h = dt.GetHours()
    if GetPref("clock24", "1") = "1" then return TwoDigits(h) + ":" + TwoDigits(dt.GetMinutes())
    suffix = " AM"
    if h >= 12 then suffix = " PM"
    h = h mod 12
    if h = 0 then h = 12
    return h.ToStr() + ":" + TwoDigits(dt.GetMinutes()) + suffix
end function

' ---------- Itens compactos: título|pôster|url|formato|tipo|id ----------
function BuildNodesFrom(list as Object, kind as String) as Object
    return BuildNodesRange(list, kind, 0, list.Count())
end function

' Monta ContentNodes de list[start .. start+count-1] (numeração continua a partir de start)
function BuildNodesRange(list as Object, kind as String, start as Integer, count as Integer) as Object
    sep = Chr(1)
    root = CreateObject("roSGNode", "ContentNode")
    favs = FavSet(kind)
    news = {}
    if kind = "series" then news = LoadEpNew()
    bad = {}
    if kind = "live" or kind = "m3u" then bad = ChFailMap()
    seenSet = {}
    resMap = {}
    titleMap = {}
    if kind = "vod"
        seenSet = WatchedSet()
        resMap = LoadResumeMap()
        titleMap = LoadTitlePosMap()
    end if
    i = start
    last = start + count - 1
    if last > list.Count() - 1 then last = list.Count() - 1
    for k = start to last
        it = list[k]
        f = it.Split(sep)
        while f.Count() < 6
            f.Push("")
        end while
        i = i + 1
        flags = ""
        if favs[FavIdOf(it)] = true then flags = "fav"
        if news.Count() > 0 and news[f[5]] <> invalid then flags = flags + ",new"
        bpos = 0 : bdur = 0
        if kind = "vod" and f[2] <> ""
            tk = ""
            if titleMap.Count() > 0 or seenSet.Count() > 0 then tk = TitleKeyVod(f[0])
            if seenSet.Count() > 0 and IsWatched(seenSet, f[2], tk) then flags = flags + ",seen"
            e = invalid
            if resMap.Count() > 0 then e = resMap[ResumeKey(f[2])]
            if e = invalid and titleMap.Count() > 0 then e = titleMap[Left(ResumeKey(tk), 12)]
            if type(e) = "roArray" and e.Count() > 2 then bpos = e[0] : bdur = e[2]
        end if
        if bad.Count() > 0
            bk = f[5]
            if bk = "" then bk = f[2]
            if ChFailCount(bad, bk) >= 2 then flags = flags + ",bad"
        end if
        n = root.CreateChild("ContentNode")
        n.setFields({ title: f[0], HDPosterUrl: f[1], url: f[2], streamFormat: f[3], shortDescriptionLine2: f[4], id: f[5], description: it, TitleSeason: i.ToStr(), shortDescriptionLine1: flags, BookmarkPosition: bpos, Length: bdur })
    end for
    return root
end function

sub SetFlag(node as Object, flag as String, on as Boolean)
    parts = []
    for each p in node.shortDescriptionLine1.Split(",")
        if p <> "" and p <> flag then parts.Push(p)
    end for
    if on then parts.Push(flag)
    node.shortDescriptionLine1 = parts.Join(",")
end sub

' ---------- Episódios novos (séries favoritas) ----------
function EpMapLoad(name as String) as Object
    sec = CreateObject("roRegistrySection", "nexotv")
    k = FavKey(name)
    if sec.Exists(k)
        j = ParseJson(sec.Read(k))
        if type(j) = "roAssociativeArray" then return j
    end if
    return {}
end function

sub EpMapSave(name as String, mp as Object)
    sec = CreateObject("roRegistrySection", "nexotv")
    sec.Write(FavKey(name), FormatJson(mp))
    sec.Flush()
end sub

function LoadEpSeen() as Object
    return EpMapLoad("epseen")
end function

sub SaveEpSeen(mp as Object)
    EpMapSave("epseen", mp)
end sub

function LoadEpNew() as Object
    return EpMapLoad("epnew")
end function

sub SaveEpNew(mp as Object)
    EpMapSave("epnew", mp)
end sub

' Abriu a série: o que tinha de novo passa a ser "visto"
sub MarkSeriesSeen(id as String)
    news = LoadEpNew()
    if news[id] = invalid then return
    seen = LoadEpSeen()
    seen[id] = news[id]
    news.Delete(id)
    SaveEpSeen(seen)
    SaveEpNew(news)
end sub

' ---------- Diagnóstico remoto (vai para o painel) ----------
' Tira usuário/senha da lista de qualquer texto
function Redact(t as String) as String
    c = m.global.creds
    if c <> invalid
        if c.user <> invalid and S(c.user) <> "" then t = t.Replace(S(c.user), "***")
        if c.pass <> invalid and S(c.pass) <> "" then t = t.Replace(S(c.pass), "***")
    end if
    return t
end function

sub Diag(kind as String, msg as String)
    q = m.global.diag
    if q = invalid then q = []
    q.Push({ at: CreateObject("roDateTime").AsSeconds(), k: kind, m: Left(Redact(msg), 280) })
    while q.Count() > 30
        q.Shift()
    end while
    m.global.diag = q
end sub

' ---------- Troca do nome antigo (PlayTV -> NexoTV) ----------
' Copia uma vez os dados guardados com o nome antigo; nada se perde na atualização.
sub MigrateRegistry()
    newSec = CreateObject("roRegistrySection", "nexotv")
    if newSec.GetKeyList().Count() > 0 then return
    old = CreateObject("roRegistrySection", "playtv")
    keys = old.GetKeyList()
    if keys.Count() = 0 then return
    for each k in keys
        newSec.Write(k, old.Read(k))
    end for
    newSec.Flush()
    CreateObject("roRegistry").Delete("playtv")
end sub

' ---------- Espaço da memória permanente (a Roku dá ~16 KB por app) ----------
function RegistryBytes() as Integer
    sec = CreateObject("roRegistrySection", "nexotv")
    n = 0
    for each k in sec.GetKeyList()
        n = n + Len(k) + Len(sec.Read(k))
    end for
    return n
end function

function ChFailMax() as Integer
    if RegistryBytes() > 12000 then return 20
    return 60
end function

' Perto do limite: corta os históricos menos importantes (o backup no site guarda o resto)
sub TrimRegistry()
    if RegistryBytes() < 13500 then return
    sec = CreateObject("roRegistrySection", "nexotv")
    for each k in sec.GetKeyList()
        if Right(k, 7) = "_chfail" then sec.Delete(k)
    end for
    w = GetPref("watched", "").Split(",")
    if w.Count() > 120
        keep = []
        for i = w.Count() - 120 to w.Count() - 1
            keep.Push(w[i])
        end for
        SetPref("watched", keep.Join(","))
    end if
    sec.Flush()
    print "[memória] históricos reduzidos: "; RegistryBytes(); " bytes"
end sub

' ---------- Backup na conta da TV (site) ----------
' Chaves que são deste aparelho e não vão para o backup
function BackupSkip() as Object
    return { last: true, last_data: true, pref_opening: true, pref_build: true, pref_panel_adult: true, pref_catblock: true }
end function

function RegistryDump() as Object
    sec = CreateObject("roRegistrySection", "nexotv")
    skip = BackupSkip()
    out = {}
    for each k in sec.GetKeyList()
        if skip[k] <> true then out[k] = sec.Read(k)
    end for
    return out
end function

sub RegistryApply(data as Object)
    if type(data) <> "roAssociativeArray" then return
    sec = CreateObject("roRegistrySection", "nexotv")
    skip = BackupSkip()
    ' substitui: apaga o que era só desta TV antes de aplicar o backup
    for each k in sec.GetKeyList()
        if skip[k] <> true then sec.Delete(k)
    end for
    for each k in data
        v = data[k]
        if skip[k] <> true and (type(v) = "roString" or type(v) = "String") then sec.Write(k, v)
    end for
    sec.Flush()
end sub

function Md5Of(txt as String) as String
    ba = CreateObject("roByteArray")
    ba.FromAsciiString(txt)
    d = CreateObject("roEVPDigest")
    d.Setup("md5")
    return d.Process(ba)
end function

' ---------- Canais que costumam falhar ----------
function ChFailMap() as Object
    return EpMapLoad("chfail")
end function

' Quantas vezes o canal caiu (aceita o formato antigo, só o número)
function ChFailCount(mp as Object, id as String) as Integer
    e = mp[id]
    if e = invalid then return 0
    if type(e) = "roAssociativeArray" then return e.n
    return e
end function

' ok = tocou bem (zera a contagem, mas guarda o histórico para o painel) · senão soma uma queda.
' Guarda no máximo 200 canais.
sub MarkChannel(id as String, ok as Boolean, title as String)
    if id = "" then return
    mp = ChFailMap()
    if ok
        if mp[id] = invalid then return
        if type(mp[id]) <> "roAssociativeArray" or mp[id].n = 0 then return
        mp[id].n = 0
    else
        n = ChFailCount(mp, id)
        tot = 0
        if type(mp[id]) = "roAssociativeArray" and mp[id].tot <> invalid then tot = mp[id].tot
        if n < 9 then n = n + 1
        mp[id] = { n: n, tot: tot + 1, t: Left(title, 30), at: CreateObject("roDateTime").AsSeconds() }
        if mp.Count() > ChFailMax()
            ' tira o mais antigo
            oldK = "" : oldT = 2147483647
            for each k in mp
                e = mp[k]
                ta = 0
                if type(e) = "roAssociativeArray" and e.at <> invalid then ta = e.at
                if ta < oldT then oldT = ta : oldK = k
            end for
            mp.Delete(oldK)
        end if
    end if
    EpMapSave("chfail", mp)
end sub

' ---------- Lembretes de programas (guia) ----------
function LoadReminders() as Object
    sec = CreateObject("roRegistrySection", "nexotv")
    k = FavKey("remind")
    if sec.Exists(k)
        j = ParseJson(sec.Read(k))
        if type(j) = "roArray" then return j
    end if
    return []
end function

sub SaveReminders(list as Object)
    sec = CreateObject("roRegistrySection", "nexotv")
    sec.Write(FavKey("remind"), FormatJson(list))
    sec.Flush()
end sub

function ReminderKey(chId as String, startS as Integer) as String
    return chId + "@" + startS.ToStr()
end function

' Liga/desliga; devolve true se ficou ligado
function ToggleReminder(r as Object) as Boolean
    list = LoadReminders()
    out = []
    removed = false
    for each x in list
        if x.k = r.k then removed = true else out.Push(x)
    end for
    if not removed then out.Push(r)
    SaveReminders(out)
    return not removed
end function

function ReminderSet() as Object
    out = {}
    for each x in LoadReminders()
        out[x.k] = true
    end for
    return out
end function

' ---------- Favoritos (por lista e por seção) ----------
function FavKey(kind as String) as String
    id = "0"
    c = m.global.creds
    if c <> invalid and c.id <> invalid then id = S(c.id)
    return "fav_" + id + "_" + kind
end function

' Favoritos valem para todas as listas (g_fav_<seção>): os de outra lista aparecem quando o título existe na aberta
function LoadFavs(kind as String) as Object
    return ResolveList("fav_" + kind, kind)
end function

function FavIdOf(compact as String) as String
    f = compact.Split(Chr(1))
    if f.Count() > 2 and f[2] <> "" then return f[2]
    if f.Count() > 5 then return "s" + f[5]
    return compact
end function

function FavSet(kind as String) as Object
    out = {}
    for each it in LoadFavs(kind)
        out[FavIdOf(it)] = true
    end for
    return out
end function

' Retorna o novo estado (true = favoritado). Máximo 40 por seção (o mais antigo sai).
function ToggleFav(kind as String, compact as String) as Boolean
    cur = ListId()
    id = FavIdOf(compact)
    t = NormT(TitleOf(compact))
    out = []
    removed = false
    for each e in LoadGList("fav_" + kind)
        if (e[0] = cur and FavIdOf(e[1]) = id) or NormT(TitleOf(e[1])) = t then removed = true else out.Push(e)
    end for
    if not removed
        out.Push([cur, compact])
        while out.Count() > 40
            out.Shift()
        end while
    end if
    SaveGList("fav_" + kind, out)
    return not removed
end function

' ---------- Continuar assistindo ----------
function ResumeKey(url as String) as String
    ba = CreateObject("roByteArray")
    ba.FromAsciiString(url)
    d = CreateObject("roEVPDigest")
    d.Setup("md5")
    return Left(d.Process(ba), 16)
end function

function LoadResumeMap() as Object
    sec = CreateObject("roRegistrySection", "nexotv")
    if not sec.Exists("resume") then return {}
    j = ParseJson(sec.Read("resume"))
    if type(j) = "roAssociativeArray" then return j
    return {}
end function

' { pos, dur } da última vez (dur = 0 se não souber)
' tk = chave do título (TitleKey): se esta lista ainda não tem posição, usa a de outra lista
function LoadResumeInfo(url as String, tk = "" as String) as Object
    e = LoadResumeMap()[ResumeKey(url)]
    if type(e) = "roArray" and e.Count() > 0
        d = 0
        if e.Count() > 2 then d = e[2]
        return { pos: e[0], dur: d }
    end if
    if tk <> ""
        e = LoadTitlePosMap()[Left(ResumeKey(tk), 12)]
        if type(e) = "roArray" and e.Count() > 2 then return { pos: e[0], dur: e[2] }
    end if
    return { pos: 0, dur: 0 }
end function

' Chave do progresso que vale em qualquer lista: f|filme  ou  e|série|temporada|episódio
function TitleKeyVod(title as String) as String
    return "f|" + NormT(title)
end function

function TitleKeyEp(series as String, season as String, ep as String) as String
    return "e|" + NormT(series) + "|" + season + "|" + ep
end function

function LoadTitlePosMap() as Object
    sec = CreateObject("roRegistrySection", "nexotv")
    if not sec.Exists("g_pos") then return {}
    j = ParseJson(sec.Read("g_pos"))
    if type(j) = "roAssociativeArray" then return j
    return {}
end function

sub SaveTitlePos(tk as String, position as Integer, duration as Integer)
    if tk = "" then return
    mp = LoadTitlePosMap()
    k = Left(ResumeKey(tk), 12)
    if position < 30 or (duration > 0 and duration - position < 90)
        if mp[k] = invalid then return
        mp.Delete(k)
    else
        mp[k] = [position, CreateObject("roDateTime").AsSeconds(), duration]
    end if
    while mp.Count() > 40
        oldK = "" : oldT = 2147483647
        for each kk in mp
            if mp[kk][1] < oldT then oldT = mp[kk][1] : oldK = kk
        end for
        mp.Delete(oldK)
    end while
    sec = CreateObject("roRegistrySection", "nexotv")
    sec.Write("g_pos", FormatJson(mp))
    sec.Flush()
end sub

' Visto nesta lista (url) ou em outra (título)
function IsWatched(seen as Object, url as String, tk = "" as String) as Boolean
    if seen[WatchedKey(url)] = true then return true
    return tk <> "" and seen[WatchedKey("t|" + tk)] = true
end function

' ---------- Episódios assistidos (chaves curtas, mais recentes no fim) ----------
function WatchedKey(url as String) as String
    return Left(ResumeKey(url), 8)
end function

function WatchedSet() as Object
    out = {}
    for each k in GetPref("watched", "").Split(",")
        if k <> "" then out[k] = true
    end for
    return out
end function

sub MarkWatched(url as String, tk = "" as String)
    k = WatchedKey(url)
    k2 = ""
    if tk <> "" then k2 = WatchedKey("t|" + tk)
    parts = []
    for each x in GetPref("watched", "").Split(",")
        if x <> "" and x <> k and x <> k2 then parts.Push(x)
    end for
    parts.Push(k)
    if k2 <> "" then parts.Push(k2)
    while parts.Count() > 250
        parts.Shift()
    end while
    SetPref("watched", parts.Join(","))
end sub

function LoadResume(url as String, tk = "" as String) as Integer
    return LoadResumeInfo(url, tk).pos
end function

sub SaveResume(url as String, position as Integer, duration as Integer)
    mp = LoadResumeMap()
    k = ResumeKey(url)
    if position < 30 or (duration > 0 and duration - position < 90)
        mp.Delete(k)
    else
        mp[k] = [position, CreateObject("roDateTime").AsSeconds(), duration]
    end if
    while mp.Count() > 40
        oldK = "" : oldT = 2147483647
        for each kk in mp
            if mp[kk][1] < oldT then oldT = mp[kk][1] : oldK = kk
        end for
        mp.Delete(oldK)
    end while
    sec = CreateObject("roRegistrySection", "nexotv")
    sec.Write("resume", FormatJson(mp))
    sec.Flush()
end sub

function FormatTime(sec as Integer) as String
    if sec < 0 then sec = 0
    h = Int(sec / 3600)
    mi = Int((sec mod 3600) / 60)
    s2 = sec mod 60
    if h > 0 then return h.ToStr() + ":" + TwoDigits(mi) + ":" + TwoDigits(s2)
    return mi.ToStr() + ":" + TwoDigits(s2)
end function

function FormatCount(n as Integer) as String
    digits = n.ToStr()
    out = ""
    while Len(digits) > 3
        out = "." + Right(digits, 3) + out
        digits = Left(digits, Len(digits) - 3)
    end while
    return digits + out
end function

' ---------- Preferências ----------
function GetPref(key as String, default as String) as String
    sec = CreateObject("roRegistrySection", "nexotv")
    if sec.Exists("pref_" + key) then return sec.Read("pref_" + key)
    return default
end function

sub SetPref(key as String, value as String)
    sec = CreateObject("roRegistrySection", "nexotv")
    sec.Write("pref_" + key, value)
    sec.Flush()
end sub

sub ClearFavs()
    sec = CreateObject("roRegistrySection", "nexotv")
    for each kind in ["live", "vod", "series", "m3u"]
        sec.Delete("g_fav_" + kind)
    end for
    sec.Flush()
end sub

sub ClearResume()
    sec = CreateObject("roRegistrySection", "nexotv")
    sec.Delete("resume")
    sec.Delete("g_pos")
    sec.Delete("g_recent")
    for each kind in ["live", "vod", "series", "m3u"]
        sec.Delete("g_cw_" + kind)
    end for
    sec.Flush()
end sub

' ---------- Controle parental ----------
function IsAdultName(name as String) as Boolean
    n = LCase(name)
    for each k in ["adult", "xxx", "+18", "18+", "porn", "erotic", "erótic", "sexy", "playboy", "hentai", "for adults", "conteudo adulto", "conteúdo adulto"]
        if Instr(1, n, k) > 0 then return true
    end for
    return false
end function

function ParentalHide() as Boolean
    if PanelAdult() then return true
    return GetPref("adult_hide", "0") = "1"
end function

function ParentalPin() as Boolean
    if PanelAdult() then return false
    return GetPref("adult_pin", "0") = "1"
end function

' Bloqueio de conteúdo adulto ligado no painel do site (some tudo e as opções)
function PanelAdult() as Boolean
    return GetPref("panel_adult", "0") = "1"
end function

' Categorias bloqueadas no painel para a lista aberta (ids): kind = live | vod | series
function BlockedCats(kind = "live" as String) as Object
    out = {}
    c = m.global.creds
    if c = invalid or c.id = invalid then return out
    j = ParseJson(GetPref("catblock", "{}"))
    if type(j) <> "roAssociativeArray" then return out
    chave = S(c.id)
    if kind = "vod" or kind = "series" then chave = chave + "|" + kind
    v = j[chave]
    if v = invalid then return out
    for each x in S(v).Split(",")
        if x <> "" then out[x] = true
    end for
    return out
end function

function OCULTOS_PATH() as String
    return "cachefs:/nexo_ocultos.json"
end function

' Canais ocultados no painel para a lista aberta: id do canal (Xtream) ou link (M3U) -> true
function HiddenChans() as Object
    out = {}
    c = m.global.creds
    if c = invalid or c.id = invalid then return out
    j = ParseJson(ReadAsciiFile(OCULTOS_PATH()))
    if type(j) <> "roAssociativeArray" then return out
    v = j[S(c.id)]
    if type(v) <> "roArray" then return out
    for each x in v
        out[S(x)] = true
    end for
    return out
end function

' Tira da lista (itens compactos) os canais ocultados no painel
function WithoutHiddenChans(list as Object, oc as Object) as Object
    if oc = invalid or oc.Count() = 0 or list = invalid then return list
    out = []
    for each it in list
        f = it.Split(Chr(1))
        hid = false
        if f.Count() > 5 and f[5] <> "" then hid = (oc[f[5]] = true)
        if not hid and f.Count() > 2 then hid = (oc[f[2]] = true)
        if not hid then out.Push(it)
    end for
    return out
end function

' O usuário já criou um PIN? (quem ligou proteção antes desta versão usa o antigo 0000)
function HasPin() as Boolean
    if GetPref("pin", "") <> "" then return true
    return GetPref("adult_hide", "0") = "1" or GetPref("adult_pin", "0") = "1"
end function

' ---------- EPG ----------
function B64Text(txt as String) as String
    if txt = "" then return ""
    ba = CreateObject("roByteArray")
    ba.FromBase64String(txt)
    t = ba.ToAsciiString()
    if t = "" then return txt
    return t
end function

function HourText(secs as Integer) as String
    dt = CreateObject("roDateTime")
    dt.FromSeconds(secs)
    dt.ToLocalTime()
    return TwoDigits(dt.GetHours()) + ":" + TwoDigits(dt.GetMinutes())
end function

' ---------- Continuar assistindo (nunca recebe conteúdo adulto) ----------
' Vale para todas as listas (g_cw_<seção>), como os favoritos
function LoadCw(kind as String) as Object
    return ResolveList("cw_" + kind, kind)
end function

' ---------- Recentes da Home (canais, filmes e episódios juntos, de todas as listas) ----------
function LoadRecent() as Object
    sec = CreateObject("roRegistrySection", "nexotv")
    if sec.Exists("g_recent")
        j = ParseJson(sec.Read("g_recent"))
        if type(j) = "roArray" then return j
    end if
    return []
end function

' r = { k: live|vod|series, c: compacto, t: título, img, u: url do vídeo, e: "T1 · E4", tk: chave do progresso }
sub PushRecent(r as Object)
    if r.c = invalid or r.c = "" or IsAdultName(r.c) or IsAdultName(S(r.t)) then return
    r.l = ListId()
    id = r.k + "|" + NormT(S(r.t))
    out = [r]
    for each x in LoadRecent()
        if x.k + "|" + NormT(S(x.t)) <> id and out.Count() < 12 then out.Push(x)
    end for
    sec = CreateObject("roRegistrySection", "nexotv")
    sec.Write("g_recent", FormatJson(out))
    sec.Flush()
end sub

sub RemoveRecent(k as String, title as String)
    id = k + "|" + NormT(title)
    out = []
    for each x in LoadRecent()
        if x.k + "|" + NormT(S(x.t)) <> id then out.Push(x)
    end for
    sec = CreateObject("roRegistrySection", "nexotv")
    sec.Write("g_recent", FormatJson(out))
    sec.Flush()
end sub

' Recentes prontos para a lista aberta: { ok: [...], miss: [...] } (miss = não existe nesta lista)
function ResolvedRecent() as Object
    cur = ListId()
    rm = LoadResMap()
    ok = [] : miss = []
    for each r in LoadRecent()
        if S(r.l) = cur or r.l = invalid
            ok.Push(r)
        else
            v = rm[r.k + "|" + NormT(S(r.t))]
            if v <> invalid and v <> ""
                r2 = {}
                r2.Append(r)
                r2.c = v
                r2.l = cur
                f = v.Split(Chr(1))
                if r.k = "vod" and f.Count() > 2 then r2.u = f[2]
                if S(r2.img) = "" and f.Count() > 1 then r2.img = f[1]
                ok.Push(r2)
            else if v <> invalid
                miss.Push(r)
            end if
        end if
    end for
    return { ok: ok, miss: miss }
end function

' Coloca no topo (mais recente primeiro); máximo 20
sub PushCw(kind as String, compact as String)
    if compact = "" or IsAdultName(compact) then return
    t = NormT(TitleOf(compact))
    out = [[ListId(), compact]]
    for each e in LoadGList("cw_" + kind)
        if NormT(TitleOf(e[1])) <> t and out.Count() < 20 then out.Push(e)
    end for
    SaveGList("cw_" + kind, out)
end sub

sub RemoveCw(kind as String, compact as String)
    t = NormT(TitleOf(compact))
    out = []
    for each e in LoadGList("cw_" + kind)
        if NormT(TitleOf(e[1])) <> t then out.Push(e)
    end for
    SaveGList("cw_" + kind, out)
end sub

' ---------- Listas globais (valem para todas as listas IPTV) ----------
function ListId() as String
    c = m.global.creds
    if c = invalid or c.id = invalid then return "0"
    return S(c.id)
end function

function TitleOf(compact as String) as String
    i = Instr(1, compact, Chr(1))
    if i = 0 then return compact
    return Left(compact, i - 1)
end function

' Título normalizado (sem acento, pontuação, "(2020)", "[4K]"): acha o mesmo filme/série em outra lista
function NormT(t as String) as String
    if m.ntRx = invalid
        m.ntRx = {
            par: CreateObject("roRegex", "\([^)]*\)|\[[^\]]*\]", ""),
            na: CreateObject("roRegex", "[^\x00-\x7F]", ""),
            a: CreateObject("roRegex", "[áàâãäÁÀÂÃÄ]", ""), e: CreateObject("roRegex", "[éèêëÉÈÊË]", ""),
            i: CreateObject("roRegex", "[íìîïÍÌÎÏ]", ""), o: CreateObject("roRegex", "[óòôõöÓÒÔÕÖ]", ""),
            u: CreateObject("roRegex", "[úùûüÚÙÛÜ]", ""), c: CreateObject("roRegex", "[çÇ]", ""), n: CreateObject("roRegex", "[ñÑ]", ""),
            sp: CreateObject("roRegex", "[^a-z0-9]+", "")
        }
    end if
    r = m.ntRx
    x = LCase(t)
    if Instr(1, x, "(") > 0 or Instr(1, x, "[") > 0 then x = r.par.ReplaceAll(x, " ")
    if r.na.IsMatch(x)
        for each k in ["a", "e", "i", "o", "u", "c", "n"]
            x = r[k].ReplaceAll(x, k)
        end for
    end if
    return r.sp.ReplaceAll(x, " ").Trim()
end function

' [[idDaLista, compacto], ...]
function LoadGList(name as String) as Object
    sec = CreateObject("roRegistrySection", "nexotv")
    if not sec.Exists("g_" + name) then return []
    j = ParseJson(sec.Read("g_" + name))
    if type(j) <> "roArray" then return []
    out = []
    for each e in j
        if type(e) = "roArray" and e.Count() = 2 then out.Push(e)
    end for
    return out
end function

sub SaveGList(name as String, list as Object)
    sec = CreateObject("roRegistrySection", "nexotv")
    sec.Write("g_" + name, FormatJson(list))
    sec.Flush()
end sub

' Títulos de outras listas achados na lista aberta (ResolveTask): "seção|título" -> compacto ("" = não tem)
function LoadResMap() as Object
    ver = 0
    if m.global.hasField("resVer") then ver = m.global.resVer
    id = ListId()
    if m.resMap <> invalid and m.resMapVer = ver and m.resMapId = id then return m.resMap
    j = HomeData("res", "tmp:/res_" + id + ".json")
    m.resMap = j : m.resMapVer = ver : m.resMapId = id
    return j
end function

' Resultado do HomeTask da lista aberta (memória; se o app acabou de abrir, o arquivo da última vez)
function HomeData(key as String, path as String) as Object
    hd = m.global.homeData
    if type(hd) = "roAssociativeArray" and S(hd.id) = ListId() and hd[key] <> invalid then return hd[key]
    j = ParseJson(ReadAsciiFile(path))
    if type(j) = "roAssociativeArray" then return j
    return {}
end function

' Itens desta lista + os de outras listas que existem nela (sem repetir)
function ResolveList(name as String, kind as String) as Object
    cur = ListId()
    rm = LoadResMap()
    out = []
    seen = {}
    for each e in LoadGList(name)
        c = invalid
        if e[0] = cur
            c = e[1]
        else
            v = rm[kind + "|" + NormT(TitleOf(e[1]))]
            if v <> invalid and v <> "" then c = v
        end if
        if c <> invalid
            id = FavIdOf(c)
            if seen[id] <> true
                seen[id] = true
                out.Push(c)
            end if
        end if
    end for
    return out
end function

' Favoritos de outras listas que não existem na aberta
function MissingIn(name as String, kind as String) as Object
    cur = ListId()
    rm = LoadResMap()
    out = []
    for each e in LoadGList(name)
        if e[0] <> cur and rm[kind + "|" + NormT(TitleOf(e[1]))] = "" then out.Push(e[1])
    end for
    return out
end function

' Uma vez (e depois de restaurar backup antigo): junta favoritos/continuar/recentes de cada lista nas listas globais
sub MigrateGlobal()
    sec = CreateObject("roRegistrySection", "nexotv")
    keys = sec.GetKeyList()
    changed = false
    for each k in keys
        p = k.Split("_")
        if p.Count() = 3 and (p[0] = "fav" or p[0] = "cw")
            kind = p[2]
            j = ParseJson(sec.Read(k))
            if kind = "recent" and p[0] = "fav"
                cur = LoadRecent()
                if type(j) = "roArray"
                    for each r in j
                        if type(r) = "roAssociativeArray" and cur.Count() < 12
                            r.l = p[1]
                            cur.Push(r)
                        end if
                    end for
                end if
                sec.Write("g_recent", FormatJson(cur))
                sec.Delete(k)
                changed = true
            else if kind = "live" or kind = "vod" or kind = "series" or kind = "m3u"
                name = p[0] + "_" + kind
                g = LoadGList(name)
                have = {}
                for each e in g
                    have[NormT(TitleOf(e[1]))] = true
                end for
                if type(j) = "roArray"
                    for each c in j
                        t = NormT(TitleOf(S(c)))
                        if have[t] <> true
                            have[t] = true
                            g.Push([p[1], S(c)])
                        end if
                    end for
                end if
                max = 40
                if p[0] = "cw" then max = 20
                while g.Count() > max
                    if p[0] = "cw" then g.Pop() else g.Shift()
                end while
                SaveGList(name, g)
                sec.Delete(k)
                changed = true
            end if
        end if
    end for
    if changed then sec.Flush()
end sub

' PIN do controle parental (quem nunca criou um usa o antigo 0000)
function ParentalPinCode() as String
    return GetPref("pin", "0000")
end function
