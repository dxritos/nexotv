' Player de filmes e episódios.
' Overlay escondido: ◀/▶ = -10s/+10s, OK/play = pausar, rewind/ff = -30s/+30s.
' Overlay visível: ◀/▶ escolhem botão, OK ativa. Posição salva para "continuar assistindo".
sub init()
    m.keyTrap = m.top.findNode("keyTrap")
    m.video = m.top.findNode("video")
    m.ui = m.top.findNode("ui")
    m.uiMode = "full"
    m.fbTimer = m.top.findNode("fbTimer")
    m.fbTimer.observeField("fire", "HideFeedback")
    m.picker = m.top.findNode("picker")
    m.pickerList = m.top.findNode("pickerList")
    m.loading = m.top.findNode("loading")
    m.hideTimer = m.top.findNode("hideTimer")
    m.saveTimer = m.top.findNode("saveTimer")
    m.video.notificationInterval = 1
    m.video.observeField("state", "OnState")
    m.global.observeField("telaMsg", "OnTelaNegada")
    m.video.observeField("position", "OnPosition")
    m.video.observeField("bufferingStatus", "OnBuffering")
    m.hideTimer.observeField("fire", "HideUi")
    m.slowTimer = m.top.findNode("slowTimer")
    m.slowTimer.observeField("fire", "OnSlow")
    m.scrubTimer = m.top.findNode("scrubTimer")
    m.scrubTimer.observeField("fire", "CommitScrub")
    m.holdTimer = m.top.findNode("holdTimer")
    m.holdTimer.observeField("fire", "OnHold")
    m.holdKey = ""
    m.holdTicks = 0
    m.scrubResume = false
    m.upNext = m.top.findNode("upNext")
    m.skipIntro = m.top.findNode("skipIntro")
    m.skFoco = 0
    m.unSel = 0
    m.unState = ""
    m.retries = 0
    m.retryTimer = m.top.findNode("retryTimer")
    m.retryTimer.observeField("fire", "RetryPlay")
    m.saveTimer.observeField("fire", "SavePos")
    m.pickerList.observeField("itemSelected", "OnPick")
    m.btnIndex = 1
    m.pendingSeek = 0
    m.focus = "buttons"
    m.scrubPos = 0
    m.scrubDir = ""
    m.scrubCount = 0
    m.scrubClock = CreateObject("roTimespan")
end sub

sub OnParams()
    m.list = m.top.params.list
    m.index = m.top.params.index
    m.cw = m.top.params.cw
    if type(m.cw) = "roAssociativeArray" then PushCw(m.cw.kind, m.cw.compact)
    startAt = m.top.params.startAt
    if startAt = invalid then startAt = -1
    PlayIndex(m.index, startAt)
end sub

sub OnActive()
    if m.top.active
        m.keyTrap.setFocus(true)
    else
        m.retryTimer.control = "stop"
        SavePos()
        m.saveTimer.control = "stop"
        m.video.control = "stop"
        m.global.videoBusy = false
        m.global.nowPlaying = {}
    end if
end sub

' Limite de telas atingido: para de tentar e explica
sub OnConns(ev as Object)
    r = ev.getData()
    if not m.top.active or type(r) <> "roAssociativeArray" or r.ok <> true then return
    d = r.data
    if d.max > 0 and d.active >= d.max
        m.retryTimer.control = "stop"
        m.retries = 99
        ShowLoading("Limite de telas atingido: " + Int(d.active).ToStr() + " de " + Int(d.max).ToStr() + " em uso." + Chr(10) + "Pare de assistir em outro aparelho e tente de novo.")
        m.top.findNode("spinner").visible = false
    end if
end sub

' Limite de telas da conta (contado pelo site): para o vídeo e explica
sub OnTelaNegada()
    msg = m.global.telaMsg
    if not m.top.active or msg = invalid or msg = "" then return
    m.retryTimer.control = "stop"
    m.retries = 99
    m.video.control = "stop"
    m.global.videoBusy = false
    m.global.nowPlaying = {}
    ShowLoading(msg)
    m.top.findNode("spinner").visible = false
end sub

' startAt: -1 = retomar automaticamente se houver posição salva
sub RetryPlay()
    at = m.retryPos
    if at = invalid or at < 1 then at = m.pendingSeek
    keep = m.retries
    PlayIndex(m.index, at)
    m.retries = keep
end sub

sub PlayIndex(i as Integer, startAt as Integer)
    m.retries = 0
    m.retryPos = invalid
    m.userPaused = false
    m.scrubResume = false
    m.unState = ""
    m.unInfo = invalid
    m.upNext.visible = false
    ResetSkip()
    item = m.list.getChild(i)
    if item = invalid then return
    m.index = i
    m.item = item
    SetNowPlaying(0, 0, false)
    m.tk = ItemTitleKey(item)
    if type(m.cw) = "roAssociativeArray" then RecordRecent(item, i)
    if startAt < 0 then startAt = LoadResume(item.url, m.tk)
    m.pendingSeek = startAt
    c = CreateObject("roSGNode", "ContentNode")
    c.setFields({ title: item.title, url: MediaUrl(item.url), streamFormat: item.streamFormat, HDPosterUrl: item.HDPosterUrl })
    m.video.control = "stop"
    m.video.content = c
    m.video.control = "play"
    m.top.findNode("title").text = item.title
    sub2 = ""
    if item.shortDescriptionLine2 = "episode" then sub2 = "Episódio " + (i + 1).ToStr() + " de " + m.list.getChildCount().ToStr()
    if startAt > 0 then sub2 = sub2 + "   Continuando de " + FormatTime(startAt)
    m.top.findNode("subtitle").text = sub2.Trim()
    ShowLoading("Carregando...")
    BuildButtons()
    ShowUi("head")
    m.saveTimer.control = "start"
end sub

' ---------- Estado / progresso ----------
sub OnState()
    st = m.video.state
    m.global.videoBusy = (st = "playing" or st = "buffering" or st = "paused")
    if m.item <> invalid and (st = "paused" or st = "playing") then SetNowPlaying(Int(m.video.position), Int(m.video.duration), st = "paused")
    if st <> "buffering" then m.slowTimer.control = "stop"
    if st = "playing"
        m.retries = 0
        m.loading.visible = false
        if m.pendingSeek > 0
            m.video.seek = m.pendingSeek
            m.pendingSeek = 0
        end if
        BuildButtons()
        if m.picker.visible = false then m.hideTimer.control = "start"
    else if st = "paused"
        BuildButtons()
        ' mantém o modo atual (pausar com a tela limpa mostra só o cabeçalho)
        if m.ui.visible then ShowUi(m.uiMode) else ShowUi("head")
        m.hideTimer.control = "stop"
    else if st = "buffering"
        ShowLoading("Carregando...")
        m.slowTimer.control = "stop"
        m.slowTimer.control = "start"
    else if st = "error" or (st = "finished" and not FimDeVerdade())
        ' "finished" sem ter chegado perto do fim = o servidor fechou a conexão (vídeo que não carrega).
        ' Antes isso contava como fim e abria o próximo episódio, que também falhava: pulava vários em seguida.
        if st = "finished" then Diag("video", m.item.title + ": terminou sem chegar ao fim (pos " + S(Int(m.video.position)) + " de " + S(Int(m.video.duration)) + " s) — tratado como falha")
        print "[player] falhou: "; m.video.errorMsg; " (código "; S(m.video.errorCode); ")"
        ' NÃO conferir o limite de telas do provedor para desistir (CLAUDE.md): ele informa 2 com plano de 3.
        ' Só reconecta; quem corta de verdade quando passa do limite é o próprio provedor.
        if m.retries < 5
            m.retries = m.retries + 1
            if Int(m.video.position) > 1 then m.retryPos = Int(m.video.position)
            ShowLoading("Conexão perdida. Reconectando em 3 s (tentativa " + m.retries.ToStr() + " de 5)")
            m.retryTimer.control = "start"
            return
        end if
        m.loading.visible = false
        Diag("video", m.item.title + ": " + S(m.video.errorMsg) + " (código " + S(m.video.errorCode) + ")")
        ShowLoading("Não foi possível reproduzir este conteúdo." + Chr(10) + m.video.errorMsg)
        m.top.findNode("spinner").visible = false
    else if st = "finished"
        SaveResume(m.item.url, 0, 0)
        SaveTitlePos(m.tk, 0, 0)
        if m.item.shortDescriptionLine2 = "episode" or m.item.shortDescriptionLine2 = "vod" then MarkWatched(m.item.url, m.tk)
        if type(m.cw) = "roAssociativeArray" and m.cw.kind = "vod" then RemoveCw("vod", m.cw.compact)
        if HasNext() and GetPref("autonext", "1") = "1" then PlayIndex(m.index + 1, 0) else Navigate({ action: "back" })
    end if
end sub

sub OnSlow()
    if m.video.state <> "buffering" then return
    m.top.findNode("loadingLbl").text = "Está demorando mais que o normal." + Chr(10) + "O servidor pode estar lento ou o formato do arquivo não é compatível." + Chr(10) + "Aperte VOLTAR para escolher outro."
end sub

sub ShowLoading(t as String)
    m.top.findNode("fb").visible = false
    if t = "Carregando..." then m.bufPct = 0
    m.loading.visible = true
    m.top.findNode("spinner").visible = true
    m.top.findNode("spinner").control = "start"
    m.top.findNode("loadingLbl").text = t
end sub

' Progresso do carregamento em dezenas (10%, 20%...). Nunca volta para trás.
sub OnBuffering()
    if m.video.state <> "buffering" or m.retries > 0 then return
    b = m.video.bufferingStatus
    if b = invalid or b.percentage = invalid then return
    p = Int(b.percentage / 10) * 10
    if p > 90 then p = 90
    if m.bufPct = invalid or p > m.bufPct then m.bufPct = p
    if m.bufPct <= 0 then t = "Carregando..." else t = "Carregando... " + m.bufPct.ToStr() + "%"
    m.top.findNode("loadingLbl").text = t
end sub

sub OnPosition()
    cur = Int(m.video.position)
    dur = Int(m.video.duration)
    m.top.findNode("posLbl").text = FormatTime(cur)
    if dur > 0
        m.top.findNode("durLbl").text = "-" + FormatTime(dur - cur) + "  /  " + FormatTime(dur)
        w = Int(1720 * cur / dur)
        if w > 1720 then w = 1720
        m.top.findNode("played").width = w
        if m.focus = "timeline" then kh = 30 else kh = 24
        m.top.findNode("knob").translation = [100 + w - kh / 2, 864 - kh / 2]
        CheckUpNext(cur, dur)
        PedirMarcas(cur, dur)
        CheckSkip(cur)
    else
        m.top.findNode("durLbl").text = ""
    end if
end sub

sub SavePos()
    if m.item = invalid then return
    curPos = Int(m.video.position)
    dur = Int(m.video.duration)
    SaveResume(m.item.url, curPos, dur)
    SaveTitlePos(m.tk, curPos, dur)
    SetNowPlaying(curPos, dur, m.userPaused = true)
    ' episódio visto: chegou nos créditos (ou nos últimos 90 s)
    if m.item.shortDescriptionLine2 = "episode" and dur > 300 and curPos > dur * 0.5
        tail = 90
        if dur >= 600 then tail = CreditsOffset(dur).s
        if tail < 90 then tail = 90
        if dur - curPos <= tail then MarkWatched(m.item.url, m.tk)
    end if
    ' filme visto: últimos 5% (mínimo 3 min de créditos)
    if m.item.shortDescriptionLine2 = "vod" and dur > 600
        tailV = Int(dur * 0.05)
        if tailV < 180 then tailV = 180
        if dur - curPos <= tailV then MarkWatched(m.item.url, m.tk)
    end if
end sub

' fim de verdade: tocou até perto do fim (com a duração conhecida), não uma conexão que caiu antes de abrir
function FimDeVerdade() as Boolean
    d = Int(m.video.duration)
    p = Int(m.video.position)
    if d <= 0 then return p > 120
    return p >= d - 90 or p >= d * 0.9
end function

function HasPrev() as Boolean
    return m.item <> invalid and m.item.shortDescriptionLine2 = "episode" and m.index > 0
end function

function HasNext() as Boolean
    return m.item <> invalid and m.item.shortDescriptionLine2 = "episode" and m.index + 1 < m.list.getChildCount()
end function

'' ---------- Linha do tempo ----------
sub EnterTimeline()
    if m.video.duration <= 0 then return
    m.focus = "timeline"
    m.scrubPos = Int(m.video.position)
    m.scrubOrigin = m.scrubPos
    m.scrubCount = 0
    t = m.top.findNode("track") : t.height = 12 : t.translation = [100, 858]
    m.top.findNode("played").height = 12 : m.top.findNode("played").translation = [100, 858]
    m.top.findNode("buffered").height = 12 : m.top.findNode("buffered").translation = [100, 858]
    k = m.top.findNode("knob") : k.width = 30 : k.height = 30
    m.top.findNode("posLbl").visible = false
    m.top.findNode("durLbl").visible = false
    m.top.findNode("scrub").visible = true
    PaintButtons()
    DrawScrub()
    TlHints([{ k: "lr", t: "Avançar / voltar" }, { k: "ok", t: "Pausar" }, { k: "ud", t: "Botões" }])
    m.hideTimer.control = "stop"
end sub

sub LeaveTimeline()
    m.focus = "buttons"
    t = m.top.findNode("track") : t.height = 8 : t.translation = [100, 860]
    m.top.findNode("played").height = 8 : m.top.findNode("played").translation = [100, 860]
    m.top.findNode("buffered").height = 8 : m.top.findNode("buffered").translation = [100, 860]
    k = m.top.findNode("knob") : k.width = 24 : k.height = 24
    m.top.findNode("posLbl").visible = true
    m.top.findNode("durLbl").visible = true
    m.top.findNode("scrub").visible = false
    PaintButtons()
    if m.uiMode = "mini" then ShowUi("head") else ShowUi("full")
end sub

sub MoveScrub(dir as String)
    dur = Int(m.video.duration)
    if dur <= 0 then return
    ' pressões seguidas na mesma direção aceleram o passo
    if dir = m.scrubDir and m.scrubClock.TotalMilliseconds() < 700 then m.scrubCount = m.scrubCount + 1 else m.scrubCount = 0
    m.scrubDir = dir
    m.scrubClock.Mark()
    base = 10
    if dur > 3600 then base = 15
    stepS = base
    if m.scrubCount >= 3 then stepS = base * 3
    if m.scrubCount >= 8 then stepS = base * 6
    if m.scrubCount >= 15 then stepS = base * 12
    if m.scrubCount >= 30 then stepS = base * 24
    if m.scrubCount >= 50 then stepS = base * 48
    if dir = "left" then m.scrubPos = m.scrubPos - stepS else m.scrubPos = m.scrubPos + stepS
    if m.scrubPos < 0 then m.scrubPos = 0
    if m.scrubPos > dur - 3 then m.scrubPos = dur - 3
    DrawScrub()
    ' pausa enquanto o usuário escolhe; retoma sozinho quando ele para de mexer
    if m.userPaused <> true and m.scrubResume <> true
        m.scrubResume = true
        m.video.control = "pause"
    end if
    m.scrubTimer.control = "stop"
    ' sempre aplica sozinho quando o usuário para de mexer
    m.scrubTimer.control = "start"
    TlHints([{ k: "lr", t: "Ajustar" }, { k: "ok", t: "Ir para " + FormatTime(m.scrubPos) + " agora" }, { k: "back", t: "Cancelar" }])
end sub

' Dicas com ícones das teclas na timeline (no lugar do texto)
sub TlHints(list as Object)
    ' dicas do controle desativadas (player limpo)
end sub

sub CommitScrub()
    m.scrubTimer.control = "stop"
    m.video.seek = m.scrubPos
    m.scrubOrigin = m.scrubPos
    if m.scrubResume
        m.scrubResume = false
        m.video.control = "resume"
    end if
    TlHints([{ k: "lr", t: "Avançar / voltar" }, { k: "ok", t: "Pausar" }, { k: "ud", t: "Botões" }])
    if m.uiMode = "mini" then LeaveTimeline()
end sub

sub DrawScrub()
    dur = Int(m.video.duration)
    if dur <= 0 then return
    x = 100 + Int(1720 * m.scrubPos / dur)
    m.top.findNode("scrubLine").translation = [x - 1, 850]
    bx = x - 70
    if bx < 60 then bx = 60
    if bx > 1720 then bx = 1720
    m.top.findNode("scrubBox").translation = [bx, 784]
    m.top.findNode("scrubLbl").translation = [bx, 784]
    m.top.findNode("scrubLbl").text = FormatTime(m.scrubPos)
end sub

' ---------- Botões ----------
sub BuildButtons()
    playIcon = "pl_pause"
    playText = "Pausar"
    if m.userPaused = true
        playIcon = "pl_play"
        playText = "Continuar"
    end if
    m.btns = []
    if HasPrev() then m.btns.Push({ id: "prev", icon: "pl_prev", t: "Episódio anterior" })
    m.btns.Append([
        { id: "rew", icon: "pl_rew", t: "Voltar 10 s" },
        { id: "play", icon: playIcon, t: playText },
        { id: "fwd", icon: "pl_fwd", t: "Avançar 10 s" },
        { id: "restart", icon: "pl_restart", t: "Do início" }
    ])
    if HasNext() then m.btns.Push({ id: "next", icon: "pl_next", t: "Próximo episódio" })
    ' mantém o foco no mesmo botão quando a lista muda (ex.: aparece "anterior")
    if m.lastBtnId <> invalid
        for i = 0 to m.btns.Count() - 1
            if m.btns[i].id = m.lastBtnId then m.btnIndex = i
        end for
    else
        for i = 0 to m.btns.Count() - 1
            if m.btns[i].id = "play" then m.btnIndex = i
        end for
    end if
    if m.btnIndex >= m.btns.Count() then m.btnIndex = 0
    PaintButtons()
end sub

function TrackCount(tracks as Dynamic) as String
    if type(tracks) = "roArray" and tracks.Count() > 0 then return " (" + tracks.Count().ToStr() + ")"
    return ""
end function

sub PaintButtons()
    if m.btnIndex < m.btns.Count() then m.lastBtnId = m.btns[m.btnIndex].id
    g = m.top.findNode("buttons")
    g.removeChildrenIndex(g.getChildCount(), 0)
    size = 80
    gap = 28
    total = m.btns.Count() * size + (m.btns.Count() - 1) * gap
    x = Int((1920 - total) / 2)
    for i = 0 to m.btns.Count() - 1
        f = (i = m.btnIndex) and m.focus = "buttons"
        r = g.createChild("Poster")
        r.translation = [x, 0]
        r.width = size
        r.height = size
        if f then r.uri = "pkg:/images/plbtn_on.png" else r.uri = "pkg:/images/plbtn_off.png"
        p = g.createChild("Poster")
        p.uri = "pkg:/images/" + m.btns[i].icon + ".png"
        p.translation = [x + 12, 12]
        p.width = 56
        p.height = 56
        x = x + size + gap
    end for
    if m.focus = "buttons"
        m.top.findNode("btnLabel").visible = true
        m.top.findNode("btnLabel").text = m.btns[m.btnIndex].t
    end if
end sub

sub Activate(id as String)
    if id = "rew"
        SeekBy(-10)
    else if id = "fwd"
        SeekBy(10)
    else if id = "play"
        TogglePause()
    else if id = "tech"
        ToggleTech()
    else if id = "restart"
        m.video.seek = 0
    else if id = "sub"
        OpenPicker("sub")
    else if id = "audio"
        OpenPicker("audio")
    else if id = "next"
        LearnCredits()
        SavePos()
        PlayIndex(m.index + 1, 0)
    else if id = "prev"
        SavePos()
        PlayIndex(m.index - 1, 0)
    end if
end sub

sub SeekBy(delta as Integer)
    p = m.video.position + delta
    if p < 0 then p = 0
    if m.video.duration > 0 and p > m.video.duration - 5 then p = m.video.duration - 5
    m.video.seek = p
end sub

' m.userPaused guarda o que o usuário quer (o estado do vídeo muda com atraso e
' passa por "buffering" depois de pular na timeline)
sub TogglePause()
    m.userPaused = not (m.userPaused = true)
    m.scrubResume = false
    if m.userPaused then m.video.control = "pause" else m.video.control = "resume"
    BuildButtons()
end sub

' ---------- Legendas / áudio ----------
sub OpenMenu()
    m.pickerKind = "menu"
    root = CreateObject("roSGNode", "ContentNode")
    root.shortDescriptionLine2 = "picker"
    root.releaseDate = "opt"
    m.pickerValues = []
    items = []
    if HasNext() then items.Push(["next", "Próximo episódio"])
    if HasPrev() then items.Push(["prev", "Episódio anterior"])
    items.Push(["restart", "Assistir do início"])
    items.Push(["tech", "Informações técnicas"])
    for each it in items
        n = root.CreateChild("ContentNode") : n.title = it[1]
        m.pickerValues.Push(it[0])
    end for
    m.top.findNode("pickerTitle").text = "Opções"
    m.top.findNode("pickerSub").text = ""
    m.pickerList.content = root
    m.pickerList.jumpToItem = 0
    m.picker.visible = true
    m.global.focusArea = "picker"
    m.top.findNode("clock").visible = false
    m.hideTimer.control = "stop"
    m.pickerList.setFocus(true)
end sub

sub OpenPicker(kind as String)
    m.pickerKind = kind
    root = CreateObject("roSGNode", "ContentNode")
    root.shortDescriptionLine2 = "picker"
    root.releaseDate = "opt"
    m.pickerValues = []
    focusIdx = 0
    if kind = "sub"
        m.top.findNode("pickerTitle").text = "Legendas"
        n = root.CreateChild("ContentNode") : n.title = "Desligadas"
        m.pickerValues.Push("")
        tracks = m.video.availableSubtitleTracks
        if type(tracks) = "roArray"
            for each t in tracks
                n = root.CreateChild("ContentNode")
                n.title = TrackLabel(t.Language, t.Description, "Legenda")
                m.pickerValues.Push(t.TrackName)
                if m.video.globalCaptionMode = "On" and m.video.subtitleTrack = t.TrackName then focusIdx = m.pickerValues.Count() - 1
            end for
        end if
    else
        m.top.findNode("pickerTitle").text = "Áudio / dublagem"
        tracks = m.video.availableAudioTracks
        if type(tracks) = "roArray"
            for each t in tracks
                n = root.CreateChild("ContentNode")
                n.title = TrackLabel(t.Language, t.Name, "Faixa " + S(t.Track))
                m.pickerValues.Push(t.Track)
                if m.video.currentAudioTrack = t.Track then focusIdx = m.pickerValues.Count() - 1
            end for
        end if
        if m.pickerValues.Count() = 0
            n = root.CreateChild("ContentNode") : n.title = "Áudio original"
            m.pickerValues.Push(invalid)
        end if
    end if
    if focusIdx < root.getChildCount() then root.getChild(focusIdx).shortDescriptionLine1 = "sel"
    n = m.pickerValues.Count()
    if kind = "sub"
        if n <= 1 then m.top.findNode("pickerSub").text = "Este conteúdo não traz legendas." else m.top.findNode("pickerSub").text = (n - 1).ToStr() + " disponível(is)"
    else
        if n <= 1 then m.top.findNode("pickerSub").text = "Este conteúdo tem só um áudio." else m.top.findNode("pickerSub").text = n.ToStr() + " disponíveis"
    end if
    m.pickerList.content = root
    m.pickerList.jumpToItem = focusIdx
    m.global.focusArea = "picker"
    m.top.findNode("clock").visible = false
    m.picker.visible = true
    m.hideTimer.control = "stop"
    m.pickerList.setFocus(true)
end sub

function TrackLabel(lang as Dynamic, desc as Dynamic, fallback as String) as String
    names = { por: "Português", pt: "Português", "pt-br": "Português (BR)", eng: "Inglês", en: "Inglês", spa: "Espanhol", es: "Espanhol", fre: "Francês", fra: "Francês", ita: "Italiano", ger: "Alemão", deu: "Alemão", jpn: "Japonês", kor: "Coreano" }
    l = LCase(S(lang))
    label = names[l]
    if label = invalid then label = UCase(S(lang))
    d = S(desc)
    if d <> "" and LCase(d) <> l then label = (label + "  " + d).Trim()
    if label = "" then label = fallback
    return label
end function

sub OnPick()
    v = m.pickerValues[m.pickerList.itemSelected]
    if m.pickerKind = "menu"
        if v = "sub" or v = "audio"
            OpenPicker(v)
        else
            ClosePicker()
            Activate(v)
        end if
        return
    end if
    if m.pickerKind = "sub"
        if v = ""
            m.video.globalCaptionMode = "Off"
        else
            m.video.subtitleTrack = v
            m.video.globalCaptionMode = "On"
        end if
    else if v <> invalid
        m.video.audioTrack = v
    end if
    ClosePicker()
end sub

sub ClosePicker()
    m.picker.visible = false
    m.top.findNode("clock").visible = true
    m.keyTrap.setFocus(true)
    ShowUi()
end sub

' ---------- Overlay ----------
' Modos: full (cabeçalho + timeline + botões) | mini (cabeçalho + timeline) | head (só cabeçalho)
sub ShowUi(mode = "full" as String)
    m.uiMode = mode
    m.top.findNode("clock").text = ClockText()
    m.top.findNode("tl").visible = (mode <> "head")
    m.top.findNode("btnBar").visible = false
    m.top.findNode("tlHints").visible = false
    m.ui.visible = true
    m.hideTimer.control = "stop"
    if m.userPaused <> true and m.focus <> "timeline" then m.hideTimer.control = "start"
end sub

' Ícone grande no centro por um instante
sub Feedback(icon as String, txt as String)
    ' carregando: o círculo de carregamento já está no centro, não sobrepõe
    if m.loading.visible then return
    fb = m.top.findNode("fb")
    ' voltar à esquerda, avançar à direita, pausar/continuar no centro
    x = 900
    if Instr(1, txt, "-") = 1 then x = 420
    if Instr(1, txt, "+") = 1 then x = 1380
    fb.translation = [x, 480]
    m.top.findNode("fbIcon").uri = "pkg:/images/" + icon + ".png"
    m.top.findNode("fbLbl").text = txt
    fb.visible = true
    m.fbTimer.control = "stop"
    m.fbTimer.control = "start"
end sub

sub HideFeedback()
    m.top.findNode("fb").visible = false
end sub

' Ação rápida com a tela limpa: só cabeçalho + ícone central
sub QuickAction(key as String)
    if key = "OK" or key = "play"
        TogglePause()
        if m.userPaused then Feedback("pl_pause", "") else Feedback("pl_play", "")
    else if key = "rewind"
        SeekBy(-30) : Feedback("pl_rew30", "-30 s")
    else if key = "fastforward"
        SeekBy(30) : Feedback("pl_fwd30", "+30 s")
    else if key = "replay"
        SeekBy(-10) : Feedback("pl_rew", "-10 s")
    end if
    if m.uiMode <> "full" or not m.ui.visible then ShowUi("head")
end sub

sub HideUi()
    if m.userPaused = true or m.picker.visible or m.focus = "timeline" then return
    m.ui.visible = false
end sub

' Segurar ◀/▶ (ou ⏪/⏩) continua movendo a timeline, cada vez mais rápido
sub StartHold(key as String)
    m.holdKey = key
    m.holdTicks = 0
    m.holdTimer.control = "stop"
    m.holdTimer.control = "start"
end sub

sub StopHold()
    m.holdKey = ""
    m.holdTimer.control = "stop"
end sub

sub OnHold()
    if m.holdKey = "" or m.focus <> "timeline" or m.picker.visible
        StopHold()
        return
    end if
    m.holdTicks = m.holdTicks + 1
    if m.holdTicks < 4 then return ' espera ~0,5s antes de repetir
    if m.holdKey = "left" or m.holdKey = "rewind" then MoveScrub("left") else MoveScrub("right")
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press
        if key = m.holdKey then StopHold()
        return false
    end if
    if m.picker.visible
        if key = "back" or key = "left"
            ClosePicker()
            return true
        end if
        return false
    end if

    if m.focus = "timeline"
        if key = "left" or key = "right"
            MoveScrub(key)
            StartHold(key)
        else if key = "OK"
            ' com ponto escolhido: vai agora; parado na posição atual: pausa/continua
            if m.scrubPos <> m.scrubOrigin or m.scrubTimer.control = "start"
                CommitScrub()
            else
                TogglePause()
                if m.userPaused then okT = "Continuar" else okT = "Pausar"
                TlHints([{ k: "lr", t: "Avançar / voltar" }, { k: "ok", t: okT }, { k: "ud", t: "Botões" }])
            end if
        else if key = "back"
            ' cancela: volta ao ponto onde estava e continua
            m.scrubTimer.control = "stop"
            m.scrubPos = m.scrubOrigin
            if m.scrubResume
                m.scrubResume = false
                m.video.control = "resume"
            end if
            LeaveTimeline()
        else if key = "down"
            if m.scrubTimer.control = "start" then CommitScrub()
            if m.focus = "timeline" then LeaveTimeline()
        else if key = "play"
            TogglePause()
        else if key = "rewind" or key = "fastforward"
            if key = "rewind" then MoveScrub("left") else MoveScrub("right")
            StartHold(key)
        end if
        return true
    end if

    if m.upNext.visible and m.focus <> "timeline"
        if key = "left" or key = "right"
            m.unSel = 1 - m.unSel
            DrawUpNext()
            return true
        else if key = "OK"
            if m.unSel = 0
                LearnCredits()
                GoNextFromCard()
            else
                DismissUpNext()
            end if
            return true
        else if key = "back"
            DismissUpNext()
            return true
        end if
    end if
    if m.skipIntro.visible and ((not m.ui.visible) or m.uiMode = "head")
        ' ◀/▶ só trocam entre "Pular" e ✕ enquanto o botão está na tela (some em 10 s)
        if key = "right" or key = "left"
            if key = "right" then m.skFoco = 1 else m.skFoco = 0
            DrawSkip()
            return true
        else if key = "OK"
            if m.skFoco = 0 then DoSkip() else IgnoreSkip()
            return true
        else if key = "back"
            IgnoreSkip()
            return true
        end if
    end if
    if key = "back"
        LearnCredits()
        SavePos()
        return false
    end if
    if key = "options"
        OpenMenu()
        return true
    end if
    if LCase(key) = "green"
        ToggleTech()
        return true
    end if
    clean = (not m.ui.visible) or m.uiMode = "head"
    if key = "play" or key = "rewind" or key = "fastforward" or key = "replay"
        if clean
            QuickAction(key)
        else
            if key = "play" then TogglePause()
            if key = "rewind" then SeekBy(-30)
            if key = "fastforward" then SeekBy(30)
            if key = "replay" then SeekBy(-10)
            ShowUi("full")
        end if
        return true
    end if

    if clean
        if key = "OK"
            QuickAction("OK")
        else if key = "left" or key = "right"
            ' só a timeline aparece (sem a barra de botões)
            ShowUi("mini")
            EnterTimeline()
            MoveScrub(key)
            StartHold(key)
        else
            ShowUi("full")
            if key = "up" then EnterTimeline()
        end if
        return true
    end if
    if key = "up"
        EnterTimeline()
        return true
    end if

    ' sem barra de botões: setas mexem a timeline, OK pausa, baixo esconde
    if key = "left" or key = "right"
        EnterTimeline()
        MoveScrub(key)
    else if key = "OK"
        QuickAction("OK")
        return true
    else if key = "down"
        m.ui.visible = false
        return true
    end if
    ShowUi("full")
    return true
end function

' ---------- Créditos / próximo episódio ----------
' Onde começam os créditos: aprende com o usuário (quanto faltava quando ele
' pulou para o próximo ou saiu perto do fim) e, sem histórico, estima pela duração.
function CreditsKey() as String
    first = m.list.getChild(0)
    if first = invalid or first.url = invalid then return ""
    ba = CreateObject("roByteArray")
    ba.FromAsciiString(first.url)
    d = CreateObject("roEVPDigest")
    d.Setup("md5")
    return "cr_" + Left(d.Process(ba), 12)
end function

function CreditsSamples() as Object
    out = []
    k = CreditsKey()
    if k = "" then return out
    for each p in GetPref(k, "").Split(",")
        if p <> "" then out.Push(Val(p))
    end for
    return out
end function

' { s: segundos antes do fim, learned: veio do histórico }
function CreditsOffset(dur as Integer) as Object
    smp = CreditsSamples()
    if smp.Count() >= 2
        smp.Sort()
        sec = Int(smp[Int(smp.Count() / 2)])
        learned = true
    else
        learned = false
        if dur <= 1800
            sec = 105
        else if dur <= 3000
            sec = 90
        else
            sec = 150
        end if
    end if
    if sec > dur / 4 then sec = Int(dur / 4)
    return { s: sec, learned: learned }
end function

sub LearnCredits()
    if m.item = invalid or m.item.shortDescriptionLine2 <> "episode" then return
    dur = Int(m.video.duration)
    cur = Int(m.video.position)
    if dur < 600 then return
    remain = dur - cur
    if remain < 15 or remain > 360 or cur < dur * 0.6 then return
    k = CreditsKey()
    if k = "" then return
    smp = CreditsSamples()
    smp.Push(remain)
    while smp.Count() > 6
        smp.Shift()
    end while
    txt = ""
    for each v in smp
        if txt <> "" then txt = txt + ","
        txt = txt + Int(v).ToStr()
    end for
    SetPref(k, txt)
end sub

sub CheckUpNext(cur as Integer, dur as Integer)
    if not HasNext() or dur < 600 then return
    if m.unInfo = invalid or m.unInfo.dur <> dur then m.unInfo = { dur: dur, off: CreditsOffset(dur) }
    off = m.unInfo.off
    start = dur - off.s
    if cur < start - 5
        ' voltou para antes dos créditos: pode mostrar de novo
        if m.unState <> "" then m.unState = ""
        m.upNext.visible = false
        return
    end if
    if cur < start or m.unState = "dismissed" then return
    if m.unState = ""
        m.unState = "shown"
        m.unStart = cur
        m.unSel = 0
        nxt = m.list.getChild(m.index + 1)
        if nxt <> invalid then m.top.findNode("unTitle").text = nxt.title
        m.upNext.visible = true
        DrawUpNext()
    end if
    if off.learned and GetPref("autonext", "1") = "1"
        secsLeft = 10 - (cur - m.unStart)
        if secsLeft <= 0
            GoNextFromCard()
            return
        end if
        m.top.findNode("unCount").text = "Começa em " + secsLeft.ToStr() + " s"
    else
        m.top.findNode("unCount").text = "Créditos a seguir"
    end if
end sub

sub DrawUpNext()
    for i = 0 to 1
        if i = m.unSel
            m.top.findNode("unB" + i.ToStr()).uri = "pkg:/images/btn_on_260.png"
            m.top.findNode("unL" + i.ToStr()).color = "0x0B0B0CFF"
        else
            m.top.findNode("unB" + i.ToStr()).uri = "pkg:/images/btn_off_260.png"
            m.top.findNode("unL" + i.ToStr()).color = "0xFFFFFFFF"
        end if
    end for
end sub

sub DismissUpNext()
    m.unState = "dismissed"
    m.upNext.visible = false
end sub

sub GoNextFromCard()
    m.upNext.visible = false
    SavePos()
    PlayIndex(m.index + 1, 0)
end sub

' ---------- Pular abertura ----------
' Aprende onde fica a abertura de cada série quando o usuário pula pela timeline
' no começo do episódio (de onde saiu até onde parou).






sub ToggleTech()
    t = m.top.findNode("tech")
    t.video = m.video
    t.open = not t.open
end sub

' Chave do progresso que vale em qualquer lista (sem histórico para conteúdo adulto)
function ItemTitleKey(item as Object) as String
    if type(m.cw) <> "roAssociativeArray" or m.cw.compact = invalid then return ""
    if item.shortDescriptionLine2 = "episode" and item.hasField("epNum")
        season = ""
        if m.list <> invalid then season = m.list.id
        return TitleKeyEp(TitleOf(m.cw.compact), season, S(item.epNum))
    end if
    return TitleKeyVod(TitleOf(m.cw.compact))
end function

' Guarda o que está tocando para a fileira "Continuar assistindo" da Home
sub RecordRecent(item as Object, i as Integer)
    if m.cw.kind = "vod"
        PushRecent({ k: "vod", c: m.cw.compact, t: item.title, img: item.HDPosterUrl, u: item.url, tk: m.tk })
    else if m.cw.kind = "series"
        f = m.cw.compact.Split(Chr(1))
        st = item.title
        if f.Count() > 0 then st = f[0]
        img = item.HDPosterUrl
        if img = "" and f.Count() > 1 then img = f[1]
        e = ""
        if item.hasField("epNum")
            e = "E" + item.epNum
            if m.list.id <> "" then e = "T" + m.list.id + " · " + e
        end if
        PushRecent({ k: "series", c: m.cw.compact, t: st, img: img, u: item.url, e: e, tk: m.tk })
    end if
end sub

' O que está tocando, para o status ao vivo no painel
sub SetNowPlaying(posS as Integer, durS as Integer, paused as Boolean)
    if m.item = invalid then return
    k = "vod"
    t = m.item.title
    sb = ""
    if m.item.shortDescriptionLine2 = "episode"
        k = "episode"
        if type(m.cw) = "roAssociativeArray" and m.cw.compact <> invalid
            f = m.cw.compact.Split(Chr(1))
            if f.Count() > 0 then t = f[0]
        end if
        sb = m.item.title
        if m.list <> invalid and m.list.id <> "" then sb = "T" + m.list.id + " · " + sb
    end if
    m.global.nowPlaying = { k: k, t: t, s: sb, pos: posS, dur: durS, paused: paused }
end sub

' ---------- Pular abertura/resumo (marcas do TheIntroDB, as mesmas do celular) ----------
sub ResetSkip()
    m.marcas = invalid
    m.marcasPedir = 0
    m.marcasTent = 0
    m.skIgn = {}
    m.skTipo = ""
    m.skDesde = 0
    m.skAte = 0
    m.aberEp = ""
    m.skFoco = 0
    m.skipIntro.visible = false
end sub

sub PedirMarcas(cur as Integer, dur as Integer)
    if m.marcas <> invalid or m.marcasPedir < 0 or cur < m.marcasPedir then return
    if m.item = invalid or m.item.shortDescriptionLine2 <> "episode" or not m.item.hasField("epNum") then return
    if m.list = invalid or m.list.id = "" or type(m.cw) <> "roAssociativeArray" or m.cw.compact = invalid then return
    f = m.cw.compact.Split(Chr(1))
    if f.Count() = 0 or f[0] = "" then return
    m.marcasPedir = -1
    m.aberIdx = m.index
    m.aberEp = f[0] + " T" + m.list.id + " E" + S(m.item.epNum)
    m.aberTask = RunTask({ cmd: "abertura", title: f[0], s: m.list.id, e: S(m.item.epNum), dur: dur, mac: GetDeviceMac(), key: GetDeviceKey() }, "OnMarcas")
end sub

sub OnMarcas()
    r = m.aberTask.response
    if r = invalid or m.aberIdx <> m.index then return
    if r.ok = true
        m.marcas = r.data
        if Trecho("intro") = invalid and Trecho("recap") = invalid then Diag("abertura", m.aberEp + ": sem marcação de abertura")
    else
        ' falha de rede: tenta de novo daqui a ~30 s de vídeo (no máximo 2 vezes)
        m.marcasTent = m.marcasTent + 1
        Diag("abertura", m.aberEp + ": " + S(r.error))
        if m.marcasTent < 3 then m.marcasPedir = Int(m.video.position) + 30
    end if
end sub

function Trecho(k as String) as Dynamic
    if m.marcas = invalid then return invalid
    t = m.marcas[k]
    if type(t) = "roArray" and t.Count() = 2 then return t
    return invalid
end function

sub CheckSkip(cur as Integer)
    tipo = ""
    ate = 0
    for each k in ["recap", "intro"]
        t = Trecho(k)
        ' aparece 2 s antes (as marcas da comunidade costumam vir um pouco atrasadas)
        if tipo = "" and t <> invalid and cur >= t[0] - 2 and cur < t[1] - 2
            tipo = k
            ate = t[1]
        end if
    end for
    clean = (not m.ui.visible) or m.uiMode = "head"
    if tipo = "" or m.skIgn.DoesExist(tipo) or not clean or m.picker.visible or m.upNext.visible or m.focus = "timeline"
        m.skipIntro.visible = false
        if tipo = "" then m.skTipo = ""
        return
    end if
    if tipo <> m.skTipo
        m.skTipo = tipo
        m.skDesde = cur
        m.skFoco = 0
    end if
    m.skAte = ate
    ' some sozinho depois de 10 s na tela
    if cur - m.skDesde >= 10 or cur < m.skDesde
        m.skIgn[tipo] = true
        m.skipIntro.visible = false
        return
    end if
    if tipo = "recap" then m.top.findNode("skipLbl").text = "Pular resumo" else m.top.findNode("skipLbl").text = "Pular abertura"
    DrawSkip()
    m.skipIntro.visible = true
end sub

sub DrawSkip()
    m.top.findNode("skipXOn").visible = (m.skFoco = 1)
    if m.skFoco = 1
        m.top.findNode("skipX").color = "0xFFFFFFFF"
        m.top.findNode("skipLbl").color = "0x0B0B0C80"
    else
        m.top.findNode("skipX").color = "0x0B0B0C73"
        m.top.findNode("skipLbl").color = "0x0B0B0CFF"
    end if
end sub

sub DoSkip()
    if m.skTipo = "" then return
    Diag("abertura", "Pulou " + m.skTipo + " de " + S(Int(m.video.position)) + " s para " + S(m.skAte) + " s: " + S(m.aberEp))
    m.skIgn[m.skTipo] = true
    m.skipIntro.visible = false
    m.video.seek = m.skAte
end sub

sub IgnoreSkip()
    if m.skTipo = "" then return
    t = Trecho(m.skTipo)
    mk = "?"
    if t <> invalid then mk = S(t[0]) + "-" + S(t[1]) + " s"
    Diag("abertura", "Marca errada? Dispensou " + m.skTipo + " em " + S(Int(m.video.position)) + " s (marca " + mk + "): " + S(m.aberEp))
    m.skIgn[m.skTipo] = true
    m.skipIntro.visible = false
end sub
