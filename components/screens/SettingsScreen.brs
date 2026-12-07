' Configurações. Menu (esquerda) -> painel (direita). Preferências e Controle parental têm opções interativas.
sub init()
    m.keyTrap = m.top.findNode("keyTrap")
    m.menu = m.top.findNode("menu")
    m.opts = m.top.findNode("opts")
    m.menu.observeField("itemFocused", "ShowPanel")
    m.menu.observeField("itemSelected", "OnMenuSelect")
    m.opts.observeField("itemSelected", "OnOptSelect")
    m.area = "menu"
    m.optsW = m.opts.itemSize[0]
    m.parentalUnlocked = false
    m.pages = [
        { id: "account", t: "Minha conta" },
        { id: "device", t: "Este aparelho" },
        { id: "prefs", t: "Preferências" },
        { id: "parental", t: "Controle parental" },
        { id: "lists", t: "Minhas listas" },
        { id: "speed", t: "Teste de conexão" },
        { id: "about", t: "Sobre o NexoTV" }
    ]
end sub

sub OnParams()
    m.ui = m.top.params.userInfo
    if type(m.ui) <> "roAssociativeArray" then m.ui = {}
    m.listName = S(m.top.params.name)
    ' conteúdo adulto bloqueado pelo painel: o "Controle parental" (PIN / ocultar) some do menu
    if PanelAdult()
        pgs = []
        for each pg in m.pages
            if pg.id <> "parental" then pgs.Push(pg)
        end for
        m.pages = pgs
    end if
    root = CreateObject("roSGNode", "ContentNode")
    root.releaseDate = "menu"
    for each pg in m.pages
        n = root.CreateChild("ContentNode")
        n.title = pg.t
    end for
    m.menu.content = root
    ShowPanel()
end sub

sub OnActive()
    if m.top.active then SetArea(m.area)
end sub

sub SetArea(a as String)
    m.area = a
    if m.menu.content <> invalid
        for each x in m.menu.content.getChildren(-1, 0)
            x.shortDescriptionLine1 = ""
        end for
        if a = "opts" then m.menu.content.getChild(m.menu.itemFocused).shortDescriptionLine1 = "sel"
    end if
    if a = "opts"
        m.global.focusArea = "opts"
        m.opts.setFocus(true)
        okT = "Alterar"
        if PageId() = "lists" then okT = "Abrir"
        if PageId() = "speed" then okT = "Testar"
        if PageId() = "device" then okT = "Fazer backup"
        m.top.findNode("hints").hints = [{ k: "ok", t: okT }, { k: "back", t: "Menu" }]
    else
        m.global.focusArea = "cats"
        m.menu.setFocus(true)
        hint = "Abrir"
        m.top.findNode("hints").hints = [{ k: "ok", t: hint }, { k: "back", t: "Voltar" }]
    end if
end sub

function PageId() as String
    i = m.menu.itemFocused
    if i < 0 or i >= m.pages.Count() then return ""
    return m.pages[i].id
end function

' ---------------- painel ----------------
sub ShowPanel()
    id = PageId()
    if id = "" then return
    m.top.findNode("feedback").text = ""
    c = m.global.creds
    if c = invalid then c = {}
    rows = []
    desc = ""
    qr = false
    m.optList = invalid
    if id = "account"
        desc = "Dados da lista que está aberta agora."
        if c.mode = "xtream"
            rows.Push(["Lista", m.listName])
            rows.Push(["Tipo", "Xtream Codes"])
            rows.Push(["Servidor", HostOnly(S(c.dns))])
            rows.Push(["Usuário", S(c.user)])
            rows.Push(["Vencimento", ExpText()])
            if S(m.ui.maxCon) <> "" then rows.Push(["Conexões simultâneas", S(m.ui.maxCon)])
        else
            rows.Push(["Lista", m.listName])
            rows.Push(["Tipo", "Lista M3U"])
            rows.Push(["Endereço", HostOnly(S(c.url))])
        end if
    else if id = "device"
        desc = "Use estes dados em nexotv.farias.app.br para gerenciar as listas pelo celular."
        k = GetDeviceKey()
        rows.Push(["Endereço MAC", GetDeviceMac()])
        rows.Push(["Senha do dispositivo", Left(k, 3) + " " + Mid(k, 4)])
        rows.Push(["Último backup", BackupAgo()])
        v = ""
        if m.bkWaiting = true then v = "Enviando..."
        m.optList = [{ id: "bknow", t: "Fazer backup agora", v: v }]
        qr = true
    else if id = "prefs"
        desc = "Ajuste o funcionamento do app. Aperte OK no item para alterar."
        clock = "24 horas"
        if GetPref("clock24", "1") <> "1" then clock = "12 horas (AM/PM)"
        m.optList = [
            { id: "autoopen", t: "Abrir a última lista ao ligar", v: OnOff(GetPref("autoopen", "1") = "1") },
            { id: "autonext", t: "Tocar o próximo episódio automaticamente", v: OnOff(GetPref("autonext", "1") = "1") },
            { id: "clock24", t: "Formato do relógio", v: clock },
            { id: "showcw", t: "Mostrar ""Continuar assistindo"" no início", v: OnOff(GetPref("show_cw", "1") = "1") },
            { id: "favs", t: "Limpar favoritos", v: "" },
            { id: "resume", t: "Limpar histórico (continuar assistindo)", v: "" }
        ]
    else if id = "parental"
        if PanelAdult()
            desc = "O conteúdo adulto foi bloqueado neste aparelho pelo administrador. Só o painel pode liberar."
            rows.Push(["Conteúdo adulto", "Bloqueado"])
        else
            desc = "Oculte ou proteja com PIN as categorias adultas. Para desligar, é preciso digitar o PIN."
            pinState = "Criar"
            if HasPin() then pinState = "Alterar"
            m.optList = [
                { id: "adult_hide", t: "Ocultar categorias adultas", v: OnOff(ParentalHide()) },
                { id: "adult_pin", t: "Pedir PIN para abrir categorias adultas", v: OnOff(GetPref("adult_pin", "0") = "1") },
                { id: "pin", t: "PIN de 4 dígitos", v: pinState }
            ]
        end if
    else if id = "lists"
        desc = "Escolha a lista para abrir. Para adicionar ou editar listas, use o celular em nexotv.farias.app.br."
        if m.playlists = invalid
            rows.Push(["Lista atual", m.listName])
            rows.Push(["Outras listas", "Carregando..."])
            if m.listsTask = invalid then m.listsTask = RunTask({ cmd: "device", mac: GetDeviceMac(), key: GetDeviceKey() }, "OnDeviceLists")
        else
            m.optList = []
            for i = 0 to m.playlists.Count() - 1
                pl = m.playlists[i]
                tipo = "M3U"
                if pl.type = "xtream" then tipo = "Xtream"
                v = tipo
                if S(pl.id) = S(c.id) then v = "Atual"
                m.optList.Push({ id: "pl", idx: i, t: S(pl.name), v: v })
            end for
            m.optList.Push({ id: "root", t: "Tela de listas e QR code", v: "" })
        end if
    else if id = "speed"
        desc = "Descubra se o travamento vem da sua internet ou do servidor da lista."
        running = m.speedTask <> invalid
        btn = "Iniciar teste"
        if running then btn = "Testando..." else if m.speed <> invalid then btn = "Testar de novo"
        stepTxt = ""
        if m.speed <> invalid then stepTxt = S(m.speed.step)
        m.optList = [{ id: "speedrun", t: btn, v: stepTxt }]
        if m.speed <> invalid
            rows.Push(["Internet", Dash(m.speed.net)])
            rows.Push(["Servidor da lista", Dash(m.speed.srv)])
            rows.Push(["Resposta do servidor", Dash(m.speed.ping)])
            if S(m.speed.verdict) <> "" then m.speedVerdict = m.speed.verdict
        end if
    else if id = "about"
        desc = "Player IPTV para Roku, com listas gerenciadas pelo celular."
        rows.Push(["Versão", CreateObject("roAppInfo").GetVersion()])
        kb = Int(RegistryBytes() / 102.4 + 0.5) / 10.0
        rows.Push(["Memória do app", Str(kb).Trim().Replace(".", ",") + " KB de 16 KB"])
        rows.Push(["Aparelho", CreateObject("roDeviceInfo").GetModelDisplayName()])
        rows.Push(["Site", "nexotv.farias.app.br"])
    end if
    m.top.findNode("pTitle").text = m.pages[m.menu.itemFocused].t
    m.top.findNode("pDesc").text = desc
    m.top.findNode("qrBox").visible = qr
    if id = "speed" or id = "device" then m.top.findNode("rows").translation = [600, 410] else m.top.findNode("rows").translation = [600, 300]
    DrawRows(rows)
    if id = "speed" and m.speed <> invalid and S(m.speed.verdict) <> "" then Feedback(m.speed.verdict)
    if m.optList <> invalid
        root = CreateObject("roSGNode", "ContentNode")
        root.shortDescriptionLine2 = "opts"
        root.releaseDate = "opt"
        for each o in m.optList
            n = root.CreateChild("ContentNode")
            n.title = o.t
            n.description = o.v
        end for
        keep = m.opts.itemFocused
        ' com o QR ao lado, a opção fica mais estreita
        if id = "device" then m.opts.itemSize = [488, m.opts.itemSize[1]] else m.opts.itemSize = [m.optsW, m.opts.itemSize[1]]
        m.opts.content = root
        if m.area = "opts" and keep > 0 and keep < m.optList.Count() then m.opts.jumpToItem = keep
        m.opts.visible = true
    else
        m.opts.visible = false
    end if
end sub

function OnOff(v as Boolean) as String
    if v then return "Sim"
    return "Não"
end function

function ExpText() as String
    if S(m.ui.exp).ToInt() <= 0 then return "Ilimitado"
    dt = CreateObject("roDateTime")
    dt.FromSeconds(S(m.ui.exp).ToInt())
    dt.ToLocalTime()
    return TwoDigits(dt.GetDayOfMonth()) + "/" + TwoDigits(dt.GetMonth()) + "/" + dt.GetYear().ToStr()
end function

function HostOnly(u as String) as String
    i = Instr(1, u, "://")
    if i > 0 then u = Mid(u, i + 3)
    j = Instr(1, u, "/")
    if j > 0 then u = Left(u, j - 1)
    return u
end function

' Linhas em duas colunas (rótulo pequeno + valor)
sub DrawRows(rows as Object)
    g = m.top.findNode("rows")
    g.removeChildrenIndex(g.getChildCount(), 0)
    for i = 0 to rows.Count() - 1
        r = rows[i]
        col = i mod 2
        lin = Int(i / 2)
        x = col * 440
        y = lin * 104
        k = g.createChild("Label")
        k.translation = [x, y]
        k.text = UCase(r[0])
        k.color = "0x6A6F7CFF"
        f1 = CreateObject("roSGNode", "Font") : f1.uri = "pkg:/fonts/Poppins-SemiBold.ttf" : f1.size = 19
        k.font = f1
        v = g.createChild("Label")
        v.translation = [x, y + 30]
        v.width = 420
        v.text = r[1]
        v.color = "0xFFFFFFFF"
        f2 = CreateObject("roSGNode", "Font") : f2.uri = "pkg:/fonts/Poppins-SemiBold.ttf" : f2.size = 32
        v.font = f2
    end for
end sub

' ---------------- ações ----------------
sub OnMenuSelect()
    if m.optList <> invalid then SetArea("opts")
end sub

sub OnDeviceLists(ev as Object)
    r = ev.getData()
    m.listsTask = invalid
    if r.ok then m.playlists = r.data else m.playlists = []
    if PageId() = "lists" then ShowPanel()
    if not r.ok then Feedback("Não foi possível carregar as listas: " + S(r.error))
end sub

sub OnOptSelect()
    o = m.optList[m.opts.itemSelected]
    if o.id = "pl"
        pl = m.playlists[o.idx]
        if o.v = "Atual"
            Feedback("Esta já é a lista aberta.")
            return
        end if
        SaveLastPlaylistData(pl)
        Navigate({ action: "login", creds: PlaylistToCreds(pl) })
        return
    else if o.id = "root"
        Navigate({ action: "root" })
        return
    else if o.id = "speedrun"
        StartSpeed()
        return
    else if o.id = "bknow"
        if m.bkObs <> true
            m.global.observeField("backupState", "OnBackupState")
            m.bkObs = true
        end if
        m.bkWaiting = true
        m.global.backupNow = true
        ShowPanel()
        return
    end if
    page = PageId()
    ' Desligar proteções ou trocar o PIN exige o PIN atual; ligar não exige
    needPin = (o.id = "pin") or (o.id = "adult_hide" and ParentalHide()) or (o.id = "adult_pin" and ParentalPin())
    if page = "parental" and needPin and not m.parentalUnlocked and HasPin()
        m.pendingOpt = o.id
        AskPin("Digite o PIN", "PIN do controle parental.", "unlock")
        return
    end if
    ' ligar uma proteção sem PIN: cria o PIN primeiro
    if page = "parental" and o.id <> "pin" and not HasPin()
        m.pendingOpt = o.id
        AskPin("Crie um PIN", "Escolha 4 dígitos. Ele será pedido para desligar a proteção.", "new")
        return
    end if
    RunOpt(o.id)
end sub

sub RunOpt(id as String)
    if id = "showcw"
        TogglePref("show_cw", "1")
    else if id = "autoopen" or id = "autonext"
        TogglePref(id, "1")
    else if id = "clock24"
        TogglePref("clock24", "1")
    else if id = "favs"
        Confirm("Limpar favoritos?", "Os favoritos de todas as listas serão removidos.", "favs")
    else if id = "resume"
        Confirm("Limpar histórico?", "As posições de filmes e episódios serão apagadas.", "resume")
    else if id = "adult_hide"
        TogglePref("adult_hide", "0")
    else if id = "adult_pin"
        TogglePref("adult_pin", "0")
    else if id = "pin"
        AskPin("Novo PIN", "Digite 4 dígitos.", "new")
    end if
end sub

sub TogglePref(key as String, def as String)
    if GetPref(key, def) = "1" then SetPref(key, "0") else SetPref(key, "1")
    ShowPanel()
    Feedback("Preferência salva.")
end sub

sub Feedback(t as String)
    lbl = m.top.findNode("feedback")
    lbl.text = t
    bad = Instr(1, t, "incorreto") > 0 or Instr(1, t, "precisa") > 0 or Instr(1, t, "Não foi") > 0 or Instr(1, t, "Fraca") > 0
    if bad then lbl.color = "0xFF6B6BFF" else lbl.color = "0x59D499FF"
end sub

' ---------------- teste de conexão ----------------
function Dash(t as Dynamic) as String
    if S(t) = "" then return "—"
    return S(t)
end function

sub StartSpeed()
    if m.speedTask <> invalid then return
    m.speed = { net: "", srv: "", ping: "", step: "Preparando...", verdict: "" }
    t = CreateObject("roSGNode", "SpeedTask")
    t.creds = m.global.creds
    t.observeField("status", "OnSpeedStatus")
    t.observeField("done", "OnSpeedDone")
    m.speedTask = t
    t.control = "RUN"
    ShowPanel()
end sub

sub OnSpeedStatus()
    if m.speedTask = invalid then return
    m.speed = m.speedTask.status
    if PageId() = "speed" then ShowPanel()
end sub

sub OnSpeedDone()
    if m.speedTask <> invalid then m.speed = m.speedTask.status
    m.speedTask = invalid
    if PageId() = "speed" then ShowPanel()
end sub

' ---------------- PIN ----------------
sub AskPin(title as String, msg as String, mode as String)
    d = CreateObject("roSGNode", "StandardPinPadDialog")
    d.title = title
    d.message = [msg]
    d.buttons = ["OK", "Cancelar"]
    d.observeField("buttonSelected", "OnPinButton")
    m.pinMode = mode
    m.pinDialog = d
    m.top.getScene().dialog = d
end sub

sub OnPinButton()
    d = m.pinDialog
    okBtn = (d.buttonSelected = 0)
    pin = S(d.pin)
    d.close = true
    SetArea(m.area)
    if not okBtn then return
    if Len(pin) <> 4
        Feedback("O PIN precisa ter 4 dígitos.")
        return
    end if
    if m.pinMode = "unlock"
        if pin = ParentalPinCode()
            m.parentalUnlocked = true
            po = m.pendingOpt
            m.pendingOpt = invalid
            RunOpt(po)
        else
            Feedback("PIN incorreto.")
        end if
    else
        SetPref("pin", pin)
        m.parentalUnlocked = true
        po = m.pendingOpt
        m.pendingOpt = invalid
        if po <> invalid and po <> "pin" and po <> ""
            RunOpt(po)
            Feedback("PIN criado e preferência salva.")
        else
            ShowPanel()
            Feedback("PIN salvo.")
        end if
    end if
end sub

' ---------------- confirmação ----------------
sub Confirm(title as String, msg as String, what as String)
    d = CreateObject("roSGNode", "StandardMessageDialog")
    d.title = title
    d.message = [msg]
    d.buttons = ["Limpar", "Cancelar"]
    d.observeField("buttonSelected", "OnConfirm")
    m.confirmWhat = what
    m.dialog = d
    m.top.getScene().dialog = d
end sub

sub OnConfirm()
    ok = (m.dialog.buttonSelected = 0)
    m.dialog.close = true
    SetArea(m.area)
    if ok
        if m.confirmWhat = "favs" then ClearFavs()
        if m.confirmWhat = "resume" then ClearResume()
        Feedback("Pronto, dados apagados.")
    end if
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press then return false
    if m.area = "menu" and key = "right" and m.optList <> invalid
        SetArea("opts")
        return true
    else if m.area = "opts" and (key = "left" or key = "back")
        SetArea("menu")
        return true
    end if
    return false
end function

' ---------------- backup ----------------
function BackupAgo() as String
    p = "cachefs:/nexo_bk_at.txt"
    t = ReadAsciiFile(p).ToInt()
    if t <= 0 then return "Ainda não feito"
    d = CreateObject("roDateTime").AsSeconds() - t
    if d < 120 then return "Agora há pouco"
    if d < 3600 then return "Há " + Int(d / 60).ToStr() + " min"
    if d < 86400 then return "Há " + Int(d / 3600).ToStr() + " h"
    return "Há " + Int(d / 86400).ToStr() + " dias"
end function

sub OnBackupState()
    if m.bkWaiting <> true then return
    m.bkWaiting = false
    if PageId() = "device" then ShowPanel()
    if m.global.backupState = "ok" then Feedback("Backup salvo no site.") else Feedback("Não foi possível enviar o backup agora.")
end sub
