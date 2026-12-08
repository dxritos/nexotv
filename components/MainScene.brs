' Gerencia a pilha de telas. Raiz: DeviceScreen (QR/MAC/senha + listas do servidor).
sub init()
    MigrateRegistry()
    MigrateGlobal()
    m.screens = m.top.findNode("screens")
    m.loading = m.top.findNode("loading")
    m.spinner = m.top.findNode("spinner")
    m.stack = []
    m.global.addField("creds", "assocarray", false)
    m.global.addField("focusArea", "string", false)
    m.global.addField("videoBusy", "boolean", false)
    m.global.addField("backupNow", "boolean", true)
    m.global.addField("diag", "array", true)
    m.global.addField("backupState", "string", true)
    m.global.addField("nowPlaying", "assocarray", false)
    m.global.addField("resVer", "integer", false)
    m.global.addField("homeData", "assocarray", false)
    m.global.addField("resolveNow", "boolean", true)
    m.global.observeField("resolveNow", "RunHomeTask")
    StartTelas()
    m.loginTimer = m.top.findNode("loginTimer")
    m.loginTimer.observeField("fire", "OnLoginTimeout")
    m.remTimer = CreateObject("roSGNode", "Timer")
    m.remTimer.duration = 20
    m.remTimer.repeat = true
    m.remTimer.observeField("fire", "CheckReminders")
    m.top.appendChild(m.remTimer)
    m.remTimer.control = "start"
    StartBackupSync()
    StartIntro()

    last = invalid
    ' Não abre sozinho se: a última abertura não terminou (travou) ou o app acabou de ser atualizado
    crashed = GetPref("opening", "0") = "1"
    updated = GetPref("build", "") <> AppBuild()
    SetPref("opening", "0")
    SetPref("build", AppBuild())
    if crashed then Diag("crash", "O app fechou sozinho ao abrir a última lista")
    if GetPref("autoopen", "1") = "1" and not crashed and not updated then last = LoadLastPlaylistData()
    if last = invalid
        Push("DeviceScreen", { autoOpen: true })
    else
        ' Abre direto a última lista (sem esperar o servidor); a tela de listas fica por baixo
        m.startup = true
        m.top.findNode("loadingBg").color = "0x0A0B10FF"
        Push("DeviceScreen", { autoOpen: false })
        HandleNav({ action: "login", creds: PlaylistToCreds(last) })
    end if
end sub

sub DoLogin(creds as Object)
    ShowLoading(true)
    m.pendingCreds = creds
    m.loginTask = CreateObject("roSGNode", "ApiTask")
    m.loginTask.request = { cmd: "login", creds: creds }
    m.loginTask.observeField("response", "OnLoginResponse")
    m.loginTask.control = "RUN"
    m.loginTimer.control = "stop"
    m.loginTimer.control = "start"
end sub

sub OnLoginTimeout()
    if not m.loading.visible then return
    if m.loginTask <> invalid
        m.loginTask.unobserveField("response")
        m.loginTask.control = "stop"
    end if
    ShowLoading(false)
    SetPref("opening", "0")
    PopToRoot()
    m.stack[0].error = "O servidor da lista demorou demais para responder. Tente de novo."
end sub

sub OnLoginResponse(ev as Object)
    m.loginTimer.control = "stop"
    res = ev.getData()
    task = ev.getRoSGNode()
    ShowLoading(false)
    c = m.pendingCreds
    if res.ok
        m.global.creds = c
        StartBgRefresh()
        RunHomeTask()
        PopToRoot()
        Push("HomeScreen", { userInfo: res.data, name: c.name })
        SetPref("opening", "0")
    else if c.fallbackUrl <> invalid
        ' API Xtream indisponível: abre como lista M3U normal
        m.global.creds = { mode: "m3u", url: c.fallbackUrl, id: c.id, name: c.name }
        PopToRoot()
        Push("ContentScreen", { kind: "m3u", name: c.name, url: c.fallbackUrl })
    else
        SetPref("opening", "0")
        Diag("login", S(c.name) + ": " + S(res.error))
        PopToRoot()
        m.stack[0].error = res.error
    end if
end sub

sub ShowLoading(show as Boolean)
    m.loading.visible = show
    if not show and m.startup = true
        m.startup = false
        m.top.findNode("loadingBg").color = "0x0B0F1AD9"
    end if
    if show then m.spinner.control = "start" else m.spinner.control = "stop"
end sub

sub Push(name as String, params as Object)
    if m.stack.Count() > 0
        prev = m.stack.Peek()
        prev.active = false
        prev.visible = false
    end if
    scr = CreateObject("roSGNode", name)
    scr.observeField("navigate", "OnNavigate")
    m.screens.appendChild(scr)
    m.stack.Push(scr)
    scr.params = params
    scr.active = true
end sub

sub Pop()
    scr = m.stack.Pop()
    scr.active = false
    if scr.hasField("closed") then scr.closed = true
    m.screens.removeChild(scr)
    top = m.stack.Peek()
    top.visible = true
    top.active = true
end sub

sub PopToRoot()
    while m.stack.Count() > 1
        Pop()
    end while
end sub

sub OnNavigate(ev as Object)
    HandleNav(ev.getData())
end sub

sub HandleNav(nav as Object)
    if nav.action = "login" then SetPref("opening", "1")
    if nav.action = "push"
        Push(nav.screen, nav.params)
    else if nav.action = "back"
        if m.stack.Count() > 1 then Pop()
    else if nav.action = "login"
        c = nav.creds
        if c.mode = "m3u"
            m.global.creds = c
            PopToRoot()
            Push("ContentScreen", { kind: "m3u", name: c.name, url: c.url })
        else
            DoLogin(c)
        end if
    else if nav.action = "root"
        PopToRoot()
        m.global.creds = {}
    end if
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press then return false
    if m.top.findNode("remCard").visible
        if key = "left" or key = "right"
            m.rcSel = 1 - m.rcSel
            DrawRemCard()
        else if key = "OK"
            if m.rcSel = 0 then RemCardGo() else HideRemCard()
        else if key = "back"
            HideRemCard()
        end if
        return true
    end if
    if m.loading.visible then return true
    if key = "back"
        top = m.stack.Peek()
        isHome = (top.subtype() = "HomeScreen") or (m.stack.Count() = 2 and top.subtype() = "ContentScreen" and top.params.kind = "m3u")
        if m.stack.Count() > 1 and not isHome then Pop() else ConfirmExit()
        return true
    end if
    return false
end function

' Voltar na tela inicial: pergunta antes de fechar o app
sub ConfirmExit()
    d = CreateObject("roSGNode", "StandardMessageDialog")
    d.title = "Sair do NexoTV?"
    d.message = ["Você pode voltar quando quiser."]
    d.buttons = ["Continuar assistindo", "Sair"]
    d.observeField("buttonSelected", "OnExitButton")
    m.exitDialog = d
    m.top.dialog = d
end sub

sub OnExitButton()
    leave = (m.exitDialog.buttonSelected = 1)
    m.exitDialog.close = true
    if leave then ExitApp()
end sub

sub ExitApp()
    for each scr in m.stack
        scr.active = false
        if scr.hasField("closed") then scr.closed = true
    end for
    if m.loginTask <> invalid then m.loginTask.control = "stop"
    m.global.exitApp = true
end sub

' ---------- Abertura animada ----------
sub StartIntro()
    m.intro = m.top.findNode("intro")
    m.introIn = m.top.findNode("introIn")
    m.introOut = m.top.findNode("introOut")
    m.introHold = m.top.findNode("introHold")
    m.introIn.observeField("state", "OnIntroIn")
    m.introOut.observeField("state", "OnIntroOut")
    m.introHold.observeField("fire", "OnIntroHold")
    m.introIn.control = "start"
    m.introSafety = m.top.findNode("introSafety")
    m.introSafety.observeField("fire", "OnIntroSafety")
    m.introSafety.control = "start"
    m.top.findNode("introSfx").control = "play"
end sub

sub OnIntroIn()
    if m.introIn.state = "stopped" then m.introHold.control = "start"
end sub

sub OnIntroHold()
    m.introOut.control = "start"
end sub

sub OnIntroOut()
    if m.introOut.state = "stopped" then m.intro.visible = false
end sub

sub OnIntroSafety()
    if m.intro.visible
        m.intro.visible = false
        m.intro.opacity = 0
    end if
end sub

' ---------- Atualização do catálogo em segundo plano ----------
' Ao entrar numa lista Xtream e a cada 6 h com o app aberto: atualiza canais,
' filmes e séries (um por vez) sem mostrar nada; quem entrar na seção já pega pronto.
sub StartBgRefresh()
    if m.bgTimer = invalid
        m.bgTimer = CreateObject("roSGNode", "Timer")
        m.bgTimer.duration = 6 * 3600
        m.bgTimer.repeat = true
        m.bgTimer.observeField("fire", "StartBgRefresh")
        m.top.appendChild(m.bgTimer)
        m.bgTimer.control = "start"
    end if
    if m.bgTask <> invalid then return
    m.bgKinds = ["live", "vod", "series"]
    NextBgRefresh()
end sub

sub NextBgRefresh()
    m.bgTask = invalid
    c = m.global.creds
    if c = invalid or c.mode = "m3u" or c.dns = invalid or m.bgKinds.Count() = 0 then return
    ' com vídeo tocando não baixa nada (evita travar a imagem): tenta de novo em 2 min
    if m.global.videoBusy = true
        if m.bgWait = invalid
            m.bgWait = CreateObject("roSGNode", "Timer")
            m.bgWait.duration = 120
            m.bgWait.observeField("fire", "NextBgRefresh")
            m.top.appendChild(m.bgWait)
        end if
        m.bgWait.control = "start"
        return
    end if
    ' só as seções que você usa
    used = GetPref("used", "")
    kind = m.bgKinds.Shift()
    while used <> "" and Instr(1, used, kind) = 0
        if m.bgKinds.Count() = 0 then return
        kind = m.bgKinds.Shift()
    end while
    t = CreateObject("roSGNode", "PrefetchTask")
    t.kind = kind
    t.creds = c
    t.silent = true
    t.observeField("state", "OnBgState")
    m.bgTask = t
    t.control = "RUN"
end sub

sub OnBgState()
    if m.bgTask <> invalid and m.bgTask.state = "stop"
        NextBgRefresh()
        if m.bgTask = invalid then RunHomeTask()
    end if
end sub

' ---------- Home em segundo plano (títulos de outras listas + sugestões) ----------
sub RunHomeTask()
    c = m.global.creds
    if c = invalid or c.id = invalid then return
    if m.homeTask <> invalid
        m.homeAgain = true
        return
    end if
    m.homeAgain = false
    t = CreateObject("roSGNode", "HomeTask")
    t.creds = c
    t.observeField("done", "OnHomeTaskDone")
    m.homeTask = t
    t.control = "RUN"
end sub

sub OnHomeTaskDone()
    if m.homeTask.result <> invalid and m.homeTask.result.id <> invalid then m.global.homeData = m.homeTask.result
    m.homeTask = invalid
    m.global.resVer = m.global.resVer + 1
    if m.homeAgain = true then RunHomeTask()
end sub

' ---------- Lembretes do guia ----------
' A cada 20 s: avisa 1 min antes do programa começar (só da lista aberta)
sub CheckReminders()
    c = m.global.creds
    if c = invalid or c.id = invalid then return
    if m.top.dialog <> invalid or m.top.findNode("remCard").visible then return
    list = LoadReminders()
    if list.Count() = 0 then return
    nowS = CreateObject("roDateTime").AsSeconds()
    keep = []
    due = invalid
    for each r in list
        if nowS > r.s + 900
            ' passou: descarta
        else if due = invalid and nowS >= r.s - 60
            due = r
        else
            keep.Push(r)
        end if
    end for
    if keep.Count() <> list.Count() then SaveReminders(keep)
    if due = invalid then return
    m.dueReminder = due
    ShowRemCard(due)
end sub

' Card pequeno no canto: guarda quem estava com o foco e devolve ao fechar
sub ShowRemCard(due as Object)
    node = m.top
    while node.focusedChild <> invalid and not node.focusedChild.isSameNode(node)
        node = node.focusedChild
    end while
    m.rcPrevFocus = node
    m.top.findNode("rcTitle").text = S(due.t)
    m.top.findNode("rcSub").text = S(due.ch) + "  ·  " + HmLocal(due.s)
    m.rcSel = 0
    DrawRemCard()
    card = m.top.findNode("remCard")
    card.visible = true
    card.setFocus(true)
    t = m.top.findNode("rcTimer")
    if m.rcObs <> true
        t.observeField("fire", "HideRemCard")
        m.rcObs = true
    end if
    t.control = "stop"
    t.control = "start"
end sub

sub DrawRemCard()
    for i = 0 to 1
        if i = m.rcSel
            m.top.findNode("rcB" + i.ToStr()).uri = "pkg:/images/btn_on_260.png"
            m.top.findNode("rcL" + i.ToStr()).color = "0x0B0B0CFF"
        else
            m.top.findNode("rcB" + i.ToStr()).uri = "pkg:/images/btn_off_260.png"
            m.top.findNode("rcL" + i.ToStr()).color = "0xFFFFFFFF"
        end if
    end for
end sub

sub HideRemCard()
    card = m.top.findNode("remCard")
    if not card.visible then return
    card.visible = false
    m.top.findNode("rcTimer").control = "stop"
    if m.rcPrevFocus <> invalid then m.rcPrevFocus.setFocus(true)
    m.rcPrevFocus = invalid
end sub

sub RemCardGo()
    due = m.dueReminder
    m.rcPrevFocus = invalid
    m.top.findNode("remCard").visible = false
    m.top.findNode("rcTimer").control = "stop"
    m.dueReminder = invalid
    if due = invalid then return
    c = m.global.creds
    if c.mode = "m3u"
        Push("ContentScreen", { kind: "m3u", name: c.name, url: c.url, playCompact: due.c })
    else
        Push("ContentScreen", { kind: "live", playCompact: due.c })
    end if
end sub

function HmLocal(t as Integer) as String
    dt = CreateObject("roDateTime")
    dt.FromSeconds(t)
    dt.ToLocalTime()
    return TwoDigits(dt.GetHours()) + ":" + TwoDigits(dt.GetMinutes())
end function


' ---------- Backup automático no site ----------
' Ao abrir: aplica uma restauração pedida pelo painel. Depois, a cada 10 s confere se algo mudou;
' quando a mudança "assenta" (10 s sem mexer) e já passou 1 min do último envio, manda o backup.
sub StartBackupSync()
    m.bkSent = ""
    ' roFileSystem é proibido na tela principal: ReadAsciiFile devolve "" se o arquivo não existir
    m.bkSent = ReadAsciiFile("cachefs:/nexo_bk.txt")
    m.bkPend = ""
    m.bkClock = CreateObject("roTimespan")
    m.bkLastSend = -999999
    m.bkGet = RunTask({ cmd: "backup_get", mac: GetDeviceMac(), key: GetDeviceKey() }, "OnBackupGet")
    ' bloqueios do painel (adulto / categorias): o ApiTask grava nas preferências
    m.flagsTask = RunTask({ cmd: "device", mac: GetDeviceMac(), key: GetDeviceKey() }, "OnFlags")
end sub

sub OnFlags(ev as Object)
    m.flagsTask = invalid
end sub

sub OnBackupGet(ev as Object)
    r = ev.getData()
    m.bkGet = invalid
    if r.ok and type(r.data) = "roAssociativeArray"
        RegistryApply(r.data)
        MigrateGlobal()
        m.global.resVer = m.global.resVer + 1
        print "[backup] restauração aplicada"
    end if
    t = CreateObject("roSGNode", "Timer")
    t.duration = 10
    t.repeat = true
    t.observeField("fire", "CheckBackup")
    m.top.appendChild(t)
    t.control = "start"
    m.bkTimer = t
end sub

sub CheckBackup()
    SendDiag()
    SendStatus()
    if m.global.backupNow = true
        m.global.backupNow = false
        m.bkForce = true
    end if
    if m.bkPut <> invalid then return
    TrimRegistry()
    txt = FormatJson(RegistryDump())
    h = Md5Of(txt)
    force = (m.bkForce = true)
    m.bkForce = false
    if h = m.bkSent and not force
        return
    end if
    if not force
        if h <> m.bkPend
            m.bkPend = h
            return
        end if
        if m.bkClock.TotalMilliseconds() - m.bkLastSend < 60000 then return
    end if
    m.bkLastSend = m.bkClock.TotalMilliseconds()
    m.bkPutHash = h
    m.bkPut = RunTask({ cmd: "backup_put", mac: GetDeviceMac(), key: GetDeviceKey(), data: txt, model: CreateObject("roDeviceInfo").GetModelDisplayName() }, "OnBackupPut")
end sub

sub OnBackupPut(ev as Object)
    r = ev.getData()
    m.bkPut = invalid
    if r.ok
        m.bkSent = m.bkPutHash
        WriteAsciiFile("cachefs:/nexo_bk.txt", m.bkSent)
        WriteAsciiFile("cachefs:/nexo_bk_at.txt", CreateObject("roDateTime").AsSeconds().ToStr())
        m.global.backupState = "ok"
    else
        m.global.backupState = "erro"
        print "[backup] "; r.error
    end if
end sub

' Envia os erros acumulados (a cada 10 s, se houver)
sub SendDiag()
    if m.diagTask <> invalid then return
    q = m.global.diag
    if q = invalid or q.Count() = 0 then return
    m.diagSending = q.Count()
    m.diagTask = RunTask({ cmd: "diag", mac: GetDeviceMac(), key: GetDeviceKey(), events: q }, "OnDiagSent")
end sub

sub OnDiagSent(ev as Object)
    r = ev.getData()
    m.diagTask = invalid
    if not r.ok then return
    q = m.global.diag
    out = []
    for i = m.diagSending to q.Count() - 1
        out.Push(q[i])
    end for
    m.global.diag = out
end sub

' ---------- Status ao vivo (painel) ----------
' A cada 60 s, ou na hora em que muda a tela / o que está tocando.
function CurrentScreenName() as String
    if m.stack.Count() = 0 then return ""
    top = m.stack.Peek()
    t = top.subtype()
    if t = "HomeScreen" then return "home"
    if t = "SettingsScreen" then return "settings"
    if t = "EpisodesScreen" then return "episodes"
    if t = "DetailsScreen" then return "details"
    if t = "DeviceScreen" then return "device"
    if t = "PlayerScreen" then return "player"
    if t = "ContentScreen" and top.params <> invalid then return S(top.params.kind)
    return ""
end function

sub SendStatus()
    if m.statusTask <> invalid then return
    np = m.global.nowPlaying
    if np = invalid or np.t = invalid or np.t = "" then np = invalid
    scr = CurrentScreenName()
    sig = scr
    if np <> invalid then sig = sig + "|" + S(np.t) + "|" + S(np.paused)
    if m.stClock = invalid
        m.stClock = CreateObject("roTimespan")
        m.stLast = -999999
        m.stSig = ""
    end if
    elapsed = m.stClock.TotalMilliseconds() - m.stLast
    if sig = m.stSig and elapsed < 60000 then return
    m.stSig = sig
    m.stLast = m.stClock.TotalMilliseconds()
    v = CreateObject("roAppInfo").GetVersion()
    m.statusTask = RunTask({ cmd: "status", mac: GetDeviceMac(), key: GetDeviceKey(), screen: scr, playing: np, version: v }, "OnStatusSent")
end sub

sub OnStatusSent(ev as Object)
    m.statusTask = invalid
end sub

' ---------- Telas simultâneas ----------
' O provedor quase nunca informa as telas em uso: a TV pega uma vaga no site quando começa a tocar,
' renova a cada 30 s e solta ao parar. Limite atingido: m.global.telaMsg avisa o player, que para.
sub StartTelas()
    m.global.addField("telaMsg", "string", true)
    m.telaOn = false
    m.telaT = ""
    m.telaTimer = CreateObject("roSGNode", "Timer")
    m.telaTimer.duration = 30
    m.telaTimer.repeat = true
    m.telaTimer.observeField("fire", "RenewTela")
    m.top.appendChild(m.telaTimer)
    m.global.observeField("nowPlaying", "OnNowPlayingTela")
end sub

sub OnNowPlayingTela()
    np = m.global.nowPlaying
    t = ""
    if np <> invalid and np.t <> invalid then t = S(np.t)
    if t <> ""
        ' mesmo título (posição/pausa mudou): a vaga já é dele
        if t = m.telaT then return
        m.telaT = t
        TelaReq("abrir")
    else if m.telaT <> ""
        m.telaT = ""
        m.telaOn = false
        m.telaTimer.control = "stop"
        TelaReq("fechar")
    end if
end sub

sub RenewTela()
    if m.telaOn then TelaReq("manter")
end sub

sub TelaReq(op as String)
    c = m.global.creds
    pid = 0
    if c <> invalid and c.id <> invalid then pid = Val(S(c.id))
    if pid = 0 and op <> "fechar" then return
    mac = GetDeviceMac()
    m.telaTask = RunTask({ cmd: "tela", op: op, pid: pid, mac: mac, key: GetDeviceKey(), sid: "tv-" + mac.Replace(":", ""), t: m.telaT }, "OnTelaResp")
end sub

sub OnTelaResp(ev as Object)
    r = ev.getData()
    if type(r) <> "roAssociativeArray" or r.op = "fechar" or m.telaT = "" then return
    if r.ok = true and r.data <> invalid and r.data.negado = true
        m.telaOn = false
        m.telaT = ""
        m.telaTimer.control = "stop"
        m.global.telaMsg = S(r.data.msg).Replace(". Pare", "." + Chr(10) + "Pare")
        return
    end if
    ' liberado (ou site sem resposta: não bloqueia e tenta renovar depois)
    if not m.telaOn
        m.telaOn = true
        m.telaTimer.control = "start"
    end if
end sub
