' Seção de conteúdo.
'  - Categorias à esquerda: carregam só com OK. Índice 0 = Favoritos.
'  - Busca no topo: na seção inteira ou só na categoria selecionada.
'  - TV ao vivo / M3U: lista de canais + miniplayer (OK de novo = tela cheia).
'  - Filmes / Séries: grade de pôsteres -> detalhes / episódios.
sub init()
    m.global.observeField("telaMsg", "OnTelaNegada")
    m.keyTrap = m.top.findNode("keyTrap")
    m.cats = m.top.findNode("cats")
    m.channels = m.top.findNode("channels")
    m.grid = m.top.findNode("grid")
    m.video = m.top.findNode("video")
    m.preview = m.top.findNode("preview")
    m.status = m.top.findNode("status")
    m.spinner = m.top.findNode("spinner")
    m.emptyIcon = m.top.findNode("emptyIcon")
    m.osd = m.top.findNode("osd")
    m.osdTimer = m.top.findNode("osdTimer")
    m.area = "cats"
    m.selCat = -1
    m.seq = 0
    m.fs = false
    m.playList = invalid
    m.playIdx = -1
    m.searching = false
    m.query = ""
    m.kbOpen = false
    m.sbW = "580"
    m.kbMode = "items"
    m.catFilter = ""
    m.selKey = invalid
    m.kbd = m.top.findNode("kbd")
    m.kbd.observeField("text", "OnKbText")
    m.kbd.observeField("done", "OnKbDone")
    m.searchTimer = m.top.findNode("searchTimer")
    m.searchTimer.observeField("fire", "RunSearch")
    m.isLive = false
    m.focusAfterLoad = false
    m.cats.observeField("itemSelected", "OnCatSelected")
    m.channels.observeField("itemSelected", "OnChannelSelected")
    m.grid.observeField("itemSelected", "OnGridSelected")
    m.grid.observeField("itemFocused", "OnItemFocusMore")
    m.channels.observeField("itemFocused", "OnItemFocusMore")
    m.video.observeField("state", "OnVideoState")
    m.osdTimer.observeField("fire", "HideOsd")
    m.guide = m.top.findNode("guide")
    m.gList = m.top.findNode("gList")
    m.gList.observeField("itemFocused", "OnGuideFocus")
    m.guideOpen = false
    m.epg = invalid
    m.epgSeq = 0
    m.epgTimer = m.top.findNode("epgTimer")
    m.epgTimer.observeField("fire", "RefreshEpgUi")
    m.slowTimer = m.top.findNode("slowTimer")
    m.slowTimer.observeField("fire", "OnSlowChannel")
    m.retryTimer = m.top.findNode("retryTimer")
    m.retryTimer.observeField("fire", "RetryChannel")
    m.retries = 0
    m.top.findNode("gHints").hints = [{ k: "ud", t: "Ver programas" }, { k: "back", t: "Fechar" }]
end sub

' ================= Configuração =================
sub OnParams()
    p = m.top.params
    m.kind = p.kind
    m.isLive = (m.kind = "live" or m.kind = "m3u")
    used = GetPref("used", "")
    if m.kind <> "m3u" and Instr(1, used, m.kind) = 0 then SetPref("used", used + m.kind + ",")
    names = { live: "TV ao Vivo", vod: "Filmes", series: "Séries", m3u: "Minha lista" }
    m.sectionName = names[m.kind]
    if m.kind = "m3u" and S(p.name) <> "" then m.sectionName = S(p.name)
    m.top.findNode("section").text = UCase(m.sectionName)
    m.top.findNode("searchLbl").text = "Pesquisar em " + m.sectionName
    m.selCat = -1
    m.top.findNode("catHints").hints = [{ k: "ok", t: "Abrir" }, { k: "star", t: "Menu" }]

    if m.isLive
        m.channels.visible = true
        m.preview.visible = true
        m.top.findNode("divider").visible = true
        m.top.findNode("searchBg").width = 580
        m.sbW = "580"
        m.top.findNode("pvHints").hints = [
            { k: "ok", t: "Assistir · tela cheia" },
            { k: "yellow", t: "Favoritar" },
            { k: "blue", t: "Guia de programação" },
            { k: "back", t: "Voltar" }
        ]
        m.top.findNode("osdHints").hints = [{ k: "ud", t: "Canais" }, { k: "lr", t: "Lista" }, { k: "ok", t: "Programação" }, { k: "blue", t: "Guia" }, { k: "yellow", t: "Favoritar" }, { k: "green", t: "Info" }]
        m.statusPos = [790, 560]
    else
        m.grid.visible = true
        m.top.findNode("searchBg").width = 1300
        m.sbW = "1300"
        m.top.findNode("catTitle").width = 1300
        gh = m.top.findNode("gridHints")
        gh.visible = true
        okText = "Detalhes"
        if m.kind = "series" then okText = "Ver episódios"
        gh.hints = [{ k: "ok", t: okText }, { k: "star", t: "Favoritar" }, { k: "back", t: "Categorias" }]
        m.statusPos = [1170, 560]
    end if

    ShowStatus("Carregando " + LCase(m.sectionName) + "...", true)
    m.top.findNode("catTitle").text = ""
    m.catalog = CreateObject("roSGNode", "CatalogTask")
    m.catalog.kind = m.kind
    m.catalog.creds = m.global.creds
    m.catalog.url = S(p.url)
    m.catalog.observeField("phase", "OnPhase")
    m.catalog.observeField("progress", "OnProgress")
    m.catalog.observeField("error", "OnCatalogError")
    m.catalog.observeField("groups", "OnGroups")
    m.catalog.observeField("response", "OnResponse")
    m.catalog.control = "RUN"
end sub

sub OnActive()
    if m.top.active
        if m.cats.content <> invalid and m.cats.content.getChildCount() > 0
            m.cats.content.getChild(2).description = LoadFavs(m.kind).Count().ToStr()
            m.cats.content.getChild(3).description = LoadCw(m.kind).Count().ToStr()
            if m.selCat = 3 and not m.searching then SelectCategory(3)
            if not m.isLive and m.grid.content <> invalid
                it = m.grid.content.getChild(m.grid.itemFocused)
                if it <> invalid then SetFlag(it, "fav", FavSet(m.kind)[FavIdOf(it.description)] = true)
                if it <> invalid and m.kind = "series" then SetFlag(it, "new", LoadEpNew()[it.id] <> invalid)
                if it <> invalid and m.kind = "vod" and it.url <> ""
                    tk = TitleKeyVod(it.title)
                    ri = LoadResumeInfo(it.url, tk)
                    it.Length = ri.dur
                    it.BookmarkPosition = ri.pos
                    SetFlag(it, "seen", IsWatched(WatchedSet(), it.url, tk))
                end if
            end if
        end if
        RestoreFocus()
    else
        if m.isLive then StopVideo()
    end if
end sub

sub OnClosed()
    if m.prefetch <> invalid then m.prefetch.control = "stop"
    StopVideo()
    if m.catalog <> invalid
        m.catalog.quit = true
        m.catalog.control = "stop"
        m.catalog = invalid
    end if
end sub

' ================= Catálogo =================
sub OnPhase()
    ph = m.catalog.phase
    if ph = "parse" then ShowStatus("Organizando canais...", true)
    if ph = "searchload" then ShowStatus("Preparando a busca na seção inteira..." + Chr(10) + "(só na primeira vez)", true)
end sub

sub OnProgress()
    ShowStatus("Organizando canais..." + Chr(10) + FormatCount(m.catalog.progress) + " itens", true)
end sub

sub OnCatalogError()
    SetPref("opening", "0")
    Diag("lista", m.sectionName + ": " + S(m.catalog.error))
    ShowStatus(m.catalog.error + Chr(10) + "Aperte VOLTAR para sair.", false)
end sub

' Ordem fixa: 0 Pesquisar categoria · 1 Todos · 2 Favoritos · 3 Continuar assistindo · 4+ categorias
sub OnGroups()
    SetPref("opening", "0")
    ' baixa o catálogo completo em segundo plano (deixa "Todos" e a busca rápidos)
    m.prefetchDone = (m.kind = "m3u")
    if not m.prefetchDone
        m.prefetch = CreateObject("roSGNode", "PrefetchTask")
        m.prefetch.kind = m.kind
        m.prefetch.creds = m.global.creds
        m.prefetch.observeField("done", "OnPrefetchDone")
        m.prefetch.observeField("status", "OnPrefetchStatus")
        m.prefetch.control = "RUN"
    end if
    groups = m.catalog.groups
    m.allCats = []
    m.excluded = []
    m.adultIdx = []
    m.adultKeys = {}
    m.catFilter = ""
    m.totalItems = 0
    hide = ParentalHide()
    ' categorias bloqueadas no painel (canais, filmes e séries) somem de tudo: lista, "Todos" e busca
    blocked = {}
    if m.isLive then blocked = BlockedCats() else blocked = BlockedCats(m.kind)
    m.hiddenCats = {}
    gi = -1
    for each g in groups.getChildren(-1, 0)
        gi = gi + 1
        adult = IsAdultName(g.title)
        if adult
            m.adultIdx.Push(gi)
            m.adultKeys[g.id] = true
        end if
        if (adult and hide) or blocked[g.id] = true
            m.excluded.Push(gi)
            m.hiddenCats[g.id] = true
        else
            m.allCats.Push({ t: g.title, d: g.description, gi: gi, adult: adult })
            m.totalItems = m.totalItems + g.description.ToInt()
        end if
    end for
    UpdateCatInfo()
    BuildCats()
    if LoadFavs(m.kind).Count() > 0
        SelectCategory(2)
    else
        m.top.findNode("catTitle").text = "Escolha uma categoria"
        m.top.findNode("count").text = ""
        ShowEmpty("Escolha uma categoria na lista ao lado" + Chr(10) + "e aperte OK para ver o conteúdo.")
    end if
    m.area = "cats"
    m.cats.jumpToItem = 1
    RestoreFocus()
    ' veio de um lembrete: abre o canal direto em tela cheia
    pc = m.top.params.playCompact
    if pc <> invalid and pc <> "" and m.isLive then OpenChannelFromOutside(pc)
end sub

' Lembrete / Home: abre a categoria do canal (para ▲▼ trocar de canal) e toca em tela cheia
sub OpenChannelFromOutside(pc as String)
    f = pc.Split(Chr(1))
    catIdx = -1
    if f.Count() > 6 and f[6] <> "" and m.catMap <> invalid
        gi = -1
        k = 0
        for each g in m.catalog.groups.getChildren(-1, 0)
            if g.id = f[6] then gi = k
            k = k + 1
        end for
        for i = 0 to m.catMap.Count() - 1
            if m.catMap[i] = gi then catIdx = i + 4
        end for
    end if
    if catIdx < 0
        PlayChannel(BuildNodesFrom([pc], m.kind), 0)
        EnterFullscreen()
        return
    end if
    id = ""
    if f.Count() > 5 then id = f[5]
    m.pendingPlay = { id: id, url: f[2], pc: pc }
    m.cats.jumpToItem = catIdx
    SelectCategory(catIdx)
end sub

sub PlayPending()
    pp = m.pendingPlay
    m.pendingPlay = invalid
    lst = CurrentList()
    idx = -1
    if lst <> invalid
        for i = 0 to lst.getChildCount() - 1
            it = lst.getChild(i)
            if (pp.id <> "" and it.id = pp.id) or it.url = pp.url
                idx = i
                exit for
            end if
        end for
    end if
    if idx < 0
        lst = BuildNodesFrom([pp.pc], m.kind)
        idx = 0
    else
        m.channels.jumpToItem = idx
    end if
    PlayChannel(lst, idx)
    EnterFullscreen()
end sub

' Tira itens de categorias escondidas (adulto oculto / bloqueadas no painel)
function Visible(list as Object) as Object
    if m.isLive
        if m.ocultos = invalid then m.ocultos = HiddenChans()
        list = WithoutHiddenChans(list, m.ocultos)
    end if
    if m.hiddenCats = invalid or m.hiddenCats.Count() = 0 then return list
    out = []
    for each it in list
        f = it.Split(Chr(1))
        if not (f.Count() > 6 and m.hiddenCats[f[6]] = true) then out.Push(it)
    end for
    return out
end function

' "Continuar assistindo" nunca mostra adulto, nem com o conteúdo liberado (e o que entrou antes sai de vez)
function NoAdult(list as Object) as Object
    out = []
    for each it in list
        if ItemIsAdult(it) then RemoveCw(m.kind, it) else out.Push(it)
    end for
    return out
end function

sub UpdateCatInfo()
    total = m.allCats.Count()
    if m.catFilter <> ""
        info = FormatCount(m.catMap.Count()) + " de " + FormatCount(total) + " categorias"
    else
        info = FormatCount(total) + " categorias"
        if m.totalItems > 0 then info = info + "  ·  " + FormatCount(m.totalItems) + " itens"
    end if
    m.top.findNode("sectionInfo").text = info
end sub

sub BuildCats()
    selKey = m.selKey
    root = CreateObject("roSGNode", "ContentNode")
    unit = "canais"
    if m.kind = "vod" then unit = "filmes"
    if m.kind = "series" then unit = "séries"
    root.releaseDate = unit
    sr = root.CreateChild("ContentNode")
    if m.catFilter = "" then sr.title = "Pesquisar categoria" else sr.title = Chr(34) + m.catFilter + Chr(34)
    sr.HDPosterUrl = "pkg:/images/ic_search_cat.png"
    sr.releaseDate = "search"
    allNode = root.CreateChild("ContentNode")
    allNode.title = AllLabel()
    allNode.HDPosterUrl = "pkg:/images/ic_all_cat.png"
    if m.totalItems > 0 then allNode.description = FormatCount(m.totalItems)
    fav = root.CreateChild("ContentNode")
    fav.title = "Favoritos"
    fav.HDPosterUrl = "pkg:/images/ic_star_cat.png"
    fav.description = LoadFavs(m.kind).Count().ToStr()
    cw = root.CreateChild("ContentNode")
    cw.title = "Continuar assistindo"
    cw.HDPosterUrl = "pkg:/images/ic_cw_cat.png"
    cw.description = LoadCw(m.kind).Count().ToStr()
    m.catMap = []
    q = LCase(m.catFilter.Trim())
    for each c in m.allCats
        if q = "" or Instr(1, LCase(c.t), q) > 0
            n = root.CreateChild("ContentNode")
            n.title = c.t
            n.description = c.d
            if c.adult then n.releaseDate = "adult"
            m.catMap.Push(c.gi)
        end if
    end for
    ' mantém a categoria aberta marcada, se ainda estiver na lista
    m.selCat = -1
    if selKey <> invalid
        if Left(selKey, 1) = "f"
            m.selCat = selKey.Mid(1).ToInt()
        else
            for i = 0 to m.catMap.Count() - 1
                if "c" + m.catMap[i].ToStr() = selKey then m.selCat = i + 4
            end for
        end if
        if m.selCat >= 0 then root.getChild(m.selCat).shortDescriptionLine1 = "sel"
    end if
    m.cats.content = root
    if m.allCats <> invalid then UpdateCatInfo()
end sub

function AllLabel() as String
    if m.kind = "vod" then return "Todos os filmes"
    if m.kind = "series" then return "Todas as séries"
    return "Todos os canais"
end function

' Escopo da busca: categoria selecionada ou seção inteira (Favoritos / Todos)
function ScopeIndex() as Integer
    if m.selCat >= 4 then return m.catMap[m.selCat - 4]
    return -1
end function

function ScopeName() as String
    if m.selCat >= 4 then return m.cats.content.getChild(m.selCat).title
    return m.sectionName
end function

sub OnCatSelected()
    if m.cats.itemSelected = 0
        OpenCatSearch()
        return
    end if
    m.focusAfterLoad = true
    SelectCategory(m.cats.itemSelected)
    if CurrentList() <> invalid and CurrentList().getChildCount() > 0
        m.focusAfterLoad = false
        FocusItems()
    end if
end sub

function SearchExclude() as Object
    ex = []
    for each x in m.excluded
        ex.Push(x)
    end for
    if ParentalPin() and m.adultUnlocked <> true
        for each x in m.adultIdx
            ex.Push(x)
        end for
    end if
    return ex
end function

sub AskAdultPin(i as Integer)
    d = CreateObject("roSGNode", "StandardPinPadDialog")
    d.title = "Conteúdo protegido"
    d.message = ["Digite o PIN do controle parental."]
    d.buttons = ["OK", "Cancelar"]
    d.observeField("buttonSelected", "OnAdultPin")
    m.pendingCat = i
    m.pinDialog = d
    m.top.getScene().dialog = d
end sub

sub OnAdultPin()
    d = m.pinDialog
    ok = (d.buttonSelected = 0) and S(d.pin) = ParentalPinCode()
    wrong = (d.buttonSelected = 0) and not ok
    d.close = true
    RestoreFocus()
    if ok
        m.adultUnlocked = true
        m.focusAfterLoad = true
        SelectCategory(m.pendingCat)
    else if wrong
        Toast("PIN incorreto")
    end if
end sub

sub SelectCategory(i as Integer)
    if i > 0 and m.cats.content.getChild(i).releaseDate = "adult" and ParentalPin() and m.adultUnlocked <> true
        AskAdultPin(i)
        return
    end if
    m.searching = false
    root = m.cats.content
    if m.selCat >= 0 and m.selCat < root.getChildCount() then root.getChild(m.selCat).shortDescriptionLine1 = ""
    m.selCat = i
    if i >= 4 then m.selKey = "c" + m.catMap[i - 4].ToStr() else m.selKey = "f" + i.ToStr()
    cat = root.getChild(i)
    cat.shortDescriptionLine1 = "sel"
    if not m.kbOpen then UpdateSearchBar()
    UpdateStarHints()
    m.top.findNode("catTitle").text = cat.title
    m.top.findNode("count").text = ""
    m.seq = m.seq + 1
    if i = 2
        SetItems(BuildNodesFrom(Visible(LoadFavs(m.kind)), m.kind), "Nenhum favorito ainda." + Chr(10) + "Aperte a tecla de asterisco (*) em um item para favoritar.")
    else if i = 3
        SetItems(BuildNodesFrom(NoAdult(Visible(LoadCw(m.kind))), m.kind), "Nada por aqui ainda." + Chr(10) + "O que você assistir aparece aqui.")
    else if i = 1
        SetItems(CreateObject("roSGNode", "ContentNode"), "")
        ShowStatus("Carregando " + LCase(AllLabel()) + "...", true)
        SendWhenReady({ type: "all", exclude: SearchExclude(), seq: m.seq, sort: SortMode() })
    else
        SetItems(CreateObject("roSGNode", "ContentNode"), "")
        ShowStatus("Carregando...", true)
        m.catalog.request = { type: "cat", index: m.catMap[i - 4], seq: m.seq, sort: SortMode() }
    end if
end sub

sub OnResponse(ev as Object)
    r = ev.getData()
    if r.more = true
        ' página seguinte: acrescenta no fim da lista atual
        m.loadingMore = false
        if r.seq <> m.moreSeq or CurrentList() = invalid then return
        kids = m.catalog.content.getChildren(-1, 0)
        CurrentList().appendChildren(kids)
        m.loaded = CurrentList().getChildCount()
        return
    end if
    if r.seq <> m.seq then return
    if not r.ok
        ShowStatus(r.error, false)
        return
    end if
    m.listSeq = r.seq
    m.total = r.total
    msg = "Nenhum item nesta categoria."
    if m.searching then msg = "Nada encontrado para " + Chr(34) + m.query + Chr(34) + "."
    SetItems(m.catalog.content, msg)
    m.loaded = CurrentList().getChildCount()
    m.loadingMore = false
    if m.searching
        if r.total >= 300 then m.top.findNode("count").text = "300+ resultados em " + ScopeName() else m.top.findNode("count").text = FormatCount(r.total) + " resultado(s) em " + ScopeName()
    else
        if r.total = 1 then m.top.findNode("count").text = "1 item" else m.top.findNode("count").text = FormatCount(r.total) + " itens"
    end if
    if m.focusAfterLoad = true and not m.kbOpen and m.area <> "items" and HasItems() then FocusItems()
    m.focusAfterLoad = false
    if m.pendingPlay <> invalid then PlayPending()
end sub

' Carrega a próxima página quando o foco chega perto do fim do que já foi carregado
sub OnItemFocusMore()
    if m.loadingMore = true or m.total = invalid or m.loaded = invalid then return
    if m.loaded >= m.total then return
    if m.isLive then f = m.channels.itemFocused else f = m.grid.itemFocused
    if f < m.loaded - 24 then return
    m.loadingMore = true
    m.moreSeq = m.listSeq
    m.catalog.request = { type: "more", offset: m.loaded, listSeq: m.listSeq, seq: m.listSeq }
end sub

' "Todos" e busca na seção inteira esperam o catálogo completo (baixado em segundo plano)
sub SendWhenReady(req as Object)
    needAll = (req.type = "all") or (req.type = "search" and req.index < 0)
    if needAll and m.prefetchDone <> true
        m.pendingReq = req
        t = "Preparando o catálogo completo..."
        if m.prefetch <> invalid and m.prefetch.status <> "" then t = m.prefetch.status
        ShowStatus(t, true)
        return
    end if
    m.catalog.request = req
end sub

sub OnPrefetchStatus()
    if m.pendingReq <> invalid then ShowStatus(m.prefetch.status, true)
end sub

sub OnPrefetchDone()
    m.global.resolveNow = true
    m.prefetchDone = true
    if m.pendingReq <> invalid
        req = m.pendingReq
        m.pendingReq = invalid
        if req.seq = m.seq then m.catalog.request = req
    end if
end sub

function CurrentList() as Dynamic
    if m.isLive then return m.channels.content
    return m.grid.content
end function

sub SetItems(node as Object, emptyMsg as String)
    if m.isLive then m.channels.content = node else m.grid.content = node
    n = node.getChildCount()
    if m.isLive and m.playList <> invalid and m.playIdx >= 0
        ' marca o canal tocando se estiver nesta lista
        cur = m.playList.getChild(m.playIdx)
        for each c in node.getChildren(-1, 0)
            if cur <> invalid and c.url = cur.url then SetFlag(c, "play", true)
        end for
    end if
    if n = 1 then m.top.findNode("count").text = "1 item" else m.top.findNode("count").text = FormatCount(n) + " itens"
    if n = 0 and emptyMsg <> ""
        ShowEmpty(emptyMsg)
    else if n > 0
        HideStatus()
    end if
end sub

' ================= Busca (teclado do app) =================
sub UpdateSearchBar()
    lbl = m.top.findNode("searchLbl")
    if m.kbOpen
        lbl.text = m.query + "|"
        lbl.color = "0xFFFFFFFF"
    else if m.searching
        lbl.text = Chr(34) + m.query + Chr(34) + "  em " + ScopeName()
        lbl.color = "0xFFFFFFFF"
    else
        lbl.text = "Pesquisar em " + ScopeName()
        if m.area = "search" then lbl.color = "0xFFFFFFFF" else lbl.color = "0x8A90A2FF"
    end if
end sub

sub OpenSearch()
    if m.kbOpen then return
    m.kbMode = "items"
    m.kbOpen = true
    m.kbd.preset = m.query
    m.kbd.visible = true
    m.top.findNode("searchBg").uri = "pkg:/images/search_box_on_" + m.sbW + ".png"
    UpdateSearchBar()
    RestoreFocus()
end sub

sub OpenCatSearch()
    if m.kbOpen then return
    m.kbMode = "cats"
    m.kbOpen = true
    m.kbd.preset = m.catFilter
    m.kbd.visible = true
    RestoreFocus()
end sub

sub OnKbText()
    if m.kbMode = "cats"
        m.catFilter = m.kbd.text
        BuildCats()
        return
    end if
    m.query = m.kbd.text
    UpdateSearchBar()
    m.searchTimer.control = "stop"
    m.searchTimer.control = "start"
end sub

sub RunSearch()
    q = m.query.Trim()
    if q = ""
        if m.searching and m.selCat >= 0 then SelectCategory(m.selCat)
        m.searching = false
        UpdateSearchBar()
        return
    end if
    m.searching = true
    m.top.findNode("catTitle").text = "Resultados para " + Chr(34) + q + Chr(34)
    m.top.findNode("count").text = "Pesquisando em " + ScopeName() + "..."
    ' limpa o que estava na tela para não confundir com os resultados
    SetItems(CreateObject("roSGNode", "ContentNode"), "")
    ShowStatus("Pesquisando...", true)
    m.seq = m.seq + 1
    SendWhenReady({ type: "search", query: q, index: ScopeIndex(), seq: m.seq, exclude: SearchExclude(), sort: SortMode() })
end sub

sub OnKbDone()
    m.kbOpen = false
    m.kbd.visible = false
    if m.kbMode = "cats"
        m.kbMode = "items"
        m.area = "cats"
        if m.catMap.Count() > 0 and m.catFilter <> "" then m.cats.jumpToItem = 4 else m.cats.jumpToItem = 0
        RestoreFocus()
        return
    end if
    m.searchTimer.control = "stop"
    if m.query.Trim() <> "" and not m.searching then RunSearch()
    if HasItems() then m.area = "items" else m.area = "search"
    RestoreFocus()
    UpdateSearchBar()
end sub

sub ClearSearch()
    m.searching = false
    m.query = ""
    m.kbOpen = false
    m.kbd = m.top.findNode("kbd")
    m.kbd.observeField("text", "OnKbText")
    m.kbd.observeField("done", "OnKbDone")
    m.searchTimer = m.top.findNode("searchTimer")
    m.searchTimer.observeField("fire", "RunSearch")
    if m.selCat >= 0 then SelectCategory(m.selCat)
    UpdateSearchBar()
end sub

' ================= TV ao vivo: miniplayer / tela cheia =================
sub OnChannelSelected()
    idx = m.channels.itemSelected
    list = m.channels.content
    if m.playList <> invalid and m.playList.isSameNode(list) and idx = m.playIdx and m.video.state <> "error"
        EnterFullscreen()
    else
        PlayChannel(list, idx)
    end if
end sub

' Adulto = categoria marcada como adulta (por id/nome) ou categoria aberta adulta
function ItemIsAdult(compact as String) as Boolean
    if IsAdultName(compact) then return true
    f = compact.Split(Chr(1))
    if f.Count() > 6 and m.adultKeys <> invalid and m.adultKeys[f[6]] = true then return true
    if m.selCat >= 4 and m.cats.content.getChild(m.selCat).releaseDate = "adult" then return true
    return false
end function

sub PlayChannel(list as Object, idx as Integer)
    m.retries = 0
    m.failMarked = false
    if m.retryTimer <> invalid then m.retryTimer.control = "stop"
    StartChannel(list, idx)
end sub

' Reconecta sozinho (o servidor costuma recusar enquanto a conexão anterior não cai)
sub RetryChannel()
    if m.playList = invalid then return
    StartChannel(m.playList, m.playIdx)
end sub

sub StartChannel(list as Object, idx as Integer)
    item = list.getChild(idx)
    if item = invalid then return
    if not ItemIsAdult(item.description)
        PushCw(m.kind, item.description)
        if m.kind = "live" then PushRecent({ k: "live", c: item.description, t: item.title, img: item.HDPosterUrl })
        if m.cats.content <> invalid then m.cats.content.getChild(3).description = LoadCw(m.kind).Count().ToStr()
    end if
    if m.playList <> invalid
        old = m.playList.getChild(m.playIdx)
        if old <> invalid then SetFlag(old, "play", false)
    end if
    m.playList = list
    m.playIdx = idx
    SetFlag(item, "play", true)
    c = CreateObject("roSGNode", "ContentNode")
    c.setFields({ title: item.title, url: MediaUrl(item.url), streamFormat: item.streamFormat, live: true })
    m.video.control = "stop"
    m.video.content = c
    m.video.control = "play"
    m.top.findNode("pvMsg").text = "Carregando canal..."
    m.top.findNode("pvTitle").text = item.title
    npS = ""
    if m.selCat >= 0 and not m.searching and m.cats.content <> invalid then npS = m.cats.content.getChild(m.selCat).title
    m.global.nowPlaying = { k: "live", t: item.title, s: npS }
    sub2 = "Canal " + item.TitleSeason
    if m.selCat >= 0 and not m.searching then sub2 = sub2 + "  ·  " + m.cats.content.getChild(m.selCat).title
    m.top.findNode("pvSub").text = sub2
    m.top.findNode("pvLive").visible = true
    m.top.findNode("pvLiveLbl").visible = true
    LoadEpg(item)
    if m.fs then ShowOsd()
end sub

' ================= Guia de programação (EPG) =================
sub LoadEpg(item as Object)
    m.epg = invalid
    m.epgSeq = m.epgSeq + 1
    RefreshEpgUi()
    if item.shortDescriptionLine2 = "live" and item.id <> ""
        m.epgTask = RunTask({ cmd: "epg", streamId: item.id, seq: m.epgSeq }, "OnEpg")
    end if
end sub

sub OnEpg(ev as Object)
    r = ev.getData()
    if r.seq <> m.epgSeq then return
    if r.ok then m.epg = r.data else m.epg = invalid
    RefreshEpgUi()
    m.epgTimer.control = "start"
    if m.guideOpen then OpenGuide()
end sub

function EpgNowIndex() as Integer
    if m.epg = invalid then return -1
    nowS = CreateObject("roDateTime").AsSeconds()
    for i = 0 to m.epg.Count() - 1
        if m.epg[i].s <= nowS and nowS < m.epg[i].e then return i
    end for
    return -1
end function

sub RefreshEpgUi()
    i = EpgNowIndex()
    pv = m.top.findNode("pvEpg")
    osd = m.top.findNode("osdEpg")
    if i < 0
        pv.visible = false
        osd.visible = false
        m.top.findNode("osdTitle").width = 1500
        return
    end if
    m.top.findNode("osdTitle").width = 680
    cur = m.epg[i]
    nowS = CreateObject("roDateTime").AsSeconds()
    frac = (nowS - cur.s) / (cur.e - cur.s)
    nowTxt = "Agora  " + SpanText(cur.s, cur.e) + "   " + cur.t
    nextTxt = ""
    if i + 1 < m.epg.Count() then nextTxt = "A seguir  " + HourText(m.epg[i + 1].s) + "   " + m.epg[i + 1].t
    m.top.findNode("pvNow").text = nowTxt
    m.top.findNode("pvNext").text = nextTxt
    m.top.findNode("pvProg").width = Int(748 * frac)
    m.top.findNode("osdNow").text = nowTxt
    m.top.findNode("osdNext").text = nextTxt
    m.top.findNode("osdProg").width = Int(400 * frac)
    pv.visible = true
    osd.visible = true
end sub

function SpanText(st as Integer, en as Integer) as String
    if en - st >= 20 * 3600 then return "Dia todo"
    return HourText(st) + " - " + HourText(en)
end function

sub OpenGuide()
    if m.playList = invalid then return
    item = m.playList.getChild(m.playIdx)
    m.guideOpen = true
    HideOsd()
    m.guide.visible = true
    m.top.findNode("gChannel").text = UCase(item.TitleSeason + "  ·  " + item.title)
    empty = m.top.findNode("gEmpty")
    if m.epg = invalid
        m.gList.content = CreateObject("roSGNode", "ContentNode")
        empty.visible = true
        if item.shortDescriptionLine2 = "live" then empty.text = "Carregando a programação..." + Chr(10) + "Se não aparecer, o servidor não envia guia para este canal." else empty.text = "Esta lista não traz guia de programação."
        m.top.findNode("gDesc").text = ""
        m.keyTrap.setFocus(true)
        return
    end if
    empty.visible = false
    nowIdx = EpgNowIndex()
    root = CreateObject("roSGNode", "ContentNode")
    for i = 0 to m.epg.Count() - 1
        p = m.epg[i]
        n = root.CreateChild("ContentNode")
        n.title = p.t
        n.description = HourText(p.s)
        st = "next"
        if nowIdx >= 0 and i < nowIdx then st = "past"
        if i = nowIdx then st = "now"
        n.shortDescriptionLine1 = st
    end for
    m.gList.content = root
    if nowIdx > 0 then m.gList.jumpToItem = nowIdx
    m.gList.setFocus(true)
    OnGuideFocus()
end sub

sub OnGuideFocus()
    if m.epg = invalid then return
    i = m.gList.itemFocused
    if i < 0 or i >= m.epg.Count() then return
    p = m.epg[i]
    d = SpanText(p.s, p.e)
    if p.d <> "" then d = d + "   " + p.d
    m.top.findNode("gDesc").text = d
end sub

sub CloseGuide()
    m.guideOpen = false
    m.guide.visible = false
    m.keyTrap.setFocus(true)
    ShowOsd()
end sub

' Mensagem no miniplayer e, na tela cheia, no centro da tela
sub SetPlayMsg(t as String)
    m.top.findNode("pvMsg").text = t
    msgBox = m.top.findNode("fsMsgBox")
    m.top.findNode("fsMsg").text = t.Replace(Chr(10), " ")
    msgBox.visible = m.fs and t <> "" and t <> "Carregando canal..."
end sub

' Limite de telas atingido: para de tentar, não marca o canal como com problema e explica
sub OnConns(ev as Object)
    r = ev.getData()
    if not m.top.active or type(r) <> "roAssociativeArray" or r.ok <> true then return
    d = r.data
    if d.max > 0 and d.active >= d.max
        m.retryTimer.control = "stop"
        m.retries = 99
        m.failMarked = true
        SetPlayMsg("Limite de telas atingido: " + Int(d.active).ToStr() + " de " + Int(d.max).ToStr() + " em uso." + Chr(10) + "Pare de assistir em outro aparelho e tente de novo.")
        if m.fs then ShowOsd()
    end if
end sub

' Limite de telas da conta (contado pelo site): para o canal, não marca como com problema e explica
sub OnTelaNegada()
    msg = m.global.telaMsg
    if not m.top.active or m.playList = invalid or msg = invalid or msg = "" then return
    if m.retryTimer <> invalid then m.retryTimer.control = "stop"
    m.retries = 99
    m.failMarked = true
    m.video.control = "stop"
    m.global.videoBusy = false
    m.global.nowPlaying = {}
    SetPlayMsg(msg)
    if m.fs then ShowOsd()
end sub

' Canal caiu ou travou: tenta de novo até 3 vezes
sub TryReconnect(reason as String)
    if m.playList = invalid then return
    print "[canal] "; reason
    ' 1ª falha: confere se a conta está com todas as telas em uso (aí não é o canal que caiu)
    if m.retries = 0 and S(m.global.creds.mode) = "xtream" then m.connsTask = RunTask({ cmd: "conns" }, "OnConns")
    if m.retries > 5 then return
    if m.retries < 5
        m.retries = m.retries + 1
        SetPlayMsg("Sinal perdido. Reconectando em 3 s (tentativa " + m.retries.ToStr() + " de 5)")
        m.retryTimer.control = "stop"
        m.retryTimer.control = "start"
    else
        SetPlayMsg("Este canal está fora do ar agora." + Chr(10) + "Troque de canal ou tente mais tarde.")
        if m.fs then ShowOsd()
        dt = m.playList.getChild(m.playIdx)
        if dt <> invalid and m.failMarked <> true then Diag("canal", dt.title + ": fora do ar (" + reason + ")")
        it = m.playList.getChild(m.playIdx)
        if it <> invalid and m.failMarked <> true
            m.failMarked = true
            MarkChannel(ChKey(it), false, it.title)
            if ChFailCount(ChFailMap(), ChKey(it)) >= 2 then SetFlag(it, "bad", true)
        end if
    end if
end sub

sub OnVideoState()
    st = m.video.state
    msg = m.top.findNode("pvMsg")
    if st <> "buffering" then m.slowTimer.control = "stop"
    m.global.videoBusy = (st = "playing" or st = "buffering")
    if st = "playing"
        m.retries = 0
        SetPlayMsg("")
        if m.playList <> invalid
            it = m.playList.getChild(m.playIdx)
            if it <> invalid and Instr(1, it.shortDescriptionLine1, "bad") > 0 then SetFlag(it, "bad", false)
            if it <> invalid then MarkChannel(ChKey(it), true, it.title)
        end if
    else if st = "buffering"
        if m.retries = 0 then SetPlayMsg("Carregando canal...")
        m.slowTimer.control = "stop"
        m.slowTimer.control = "start"
    else if st = "finished"
        ' ao vivo não "termina": o servidor cortou a transmissão
        TryReconnect("transmissão encerrada pelo servidor")
    else if st = "error"
        ' diagnóstico no console (sem usuário/senha da lista)
        u = S(m.video.content.url)
        c = m.global.creds
        if c <> invalid and c.user <> invalid and c.user <> "" then u = u.Replace(S(c.user), "***").Replace(S(c.pass), "***")
        print "[canal] falhou: "; m.video.errorMsg; " (código "; S(m.video.errorCode); ") "; u
        TryReconnect("erro: " + m.video.errorMsg)
    end if
end sub

' Fecha o miniplayer sem sair da tela
sub StopPreview()
    m.top.findNode("fsMsgBox").visible = false
    if m.retryTimer <> invalid then m.retryTimer.control = "stop"
    if m.playList <> invalid
        old = m.playList.getChild(m.playIdx)
        if old <> invalid then SetFlag(old, "play", false)
    end if
    m.playList = invalid
    m.playIdx = -1
    m.video.control = "stop"
    m.global.nowPlaying = {}
    m.epg = invalid
    m.epgSeq = m.epgSeq + 1
    m.epgTimer.control = "stop"
    m.top.findNode("pvMsg").text = "Player fechado." + Chr(10) + "Escolha um canal e aperte OK"
    m.top.findNode("pvTitle").text = ""
    m.top.findNode("pvSub").text = ""
    m.top.findNode("pvLive").visible = false
    m.top.findNode("pvLiveLbl").visible = false
    m.top.findNode("pvEpg").visible = false
    if m.area = "preview" then m.area = "items"
    RestoreFocus()
end sub

sub OnSlowChannel()
    if m.video.state <> "buffering" then return
    TryReconnect("sem resposta há 5 s")
end sub

sub StopVideo()
    if m.retryTimer <> invalid then m.retryTimer.control = "stop"
    if m.video <> invalid then m.video.control = "stop"
    m.global.videoBusy = false
    m.global.nowPlaying = {}
end sub

sub EnterFullscreen()
    if m.playList = invalid then return
    m.fsClock = CreateObject("roTimespan")
    m.fs = true
    m.top.findNode("ui").visible = false
    m.top.findNode("pvChrome").visible = false
    m.top.findNode("pvFrame").visible = false
    m.top.findNode("pvInfo").visible = false
    m.top.findNode("bg").color = "0x000000FF"
    m.preview.translation = [0, 0]
    m.video.width = 1920
    m.video.height = 1080
    m.keyTrap.setFocus(true)
    ShowOsd()
end sub

sub ExitFullscreen()
    m.top.findNode("fsMsgBox").visible = false
    if m.zapOpen = true then CloseZap()
    m.top.findNode("tech").open = false
    if m.guideOpen
        m.guideOpen = false
        m.guide.visible = false
    end if
    m.fs = false
    HideOsd()
    m.preview.translation = [1136, 40]
    m.video.width = 748
    m.video.height = 421
    m.top.findNode("bg").color = "0x0A0B10FF"
    m.top.findNode("ui").visible = true
    m.top.findNode("pvChrome").visible = true
    m.top.findNode("pvFrame").visible = true
    m.top.findNode("pvInfo").visible = true
    if m.playList <> invalid and m.playList.isSameNode(m.channels.content) then m.channels.jumpToItem = m.playIdx
    m.area = "items"
    RestoreFocus()
end sub

sub ShowOsd()
    if m.zapOpen = true or m.egridOpen = true then return
    item = m.playList.getChild(m.playIdx)
    if item = invalid then return
    m.top.findNode("osdNum").text = item.TitleSeason
    m.top.findNode("osdNumS").text = item.TitleSeason
    hasLogo = item.HDPosterUrl <> invalid and item.HDPosterUrl <> ""
    m.top.findNode("osdLogoBox").visible = hasLogo
    m.top.findNode("osdNum").visible = not hasLogo
    m.top.findNode("osdNumBg").visible = not hasLogo
    tx = 230
    if hasLogo then
        m.top.findNode("osdLogo").uri = item.HDPosterUrl
        tx = 300
    end if
    m.top.findNode("osdTitle").translation = [tx, 858]
    m.top.findNode("osdFav").translation = [tx, 924]
    m.top.findNode("osdTitle").text = item.title
    isFav = Instr(1, item.shortDescriptionLine1, "fav") > 0
    m.top.findNode("osdFav").visible = isFav
    sub2 = (m.playIdx + 1).ToStr() + " de " + m.playList.getChildCount().ToStr()
    if isFav then m.top.findNode("osdSub").translation = [tx + 46, 922] else m.top.findNode("osdSub").translation = [tx, 922]
    m.top.findNode("osdSub").text = sub2
    m.top.findNode("osdClock").text = ClockText()
    m.osd.visible = true
    m.osdTimer.control = "stop"
    m.osdTimer.control = "start"
end sub

sub HideOsd()
    m.osd.visible = false
end sub

sub Zap(delta as Integer)
    n = m.playList.getChildCount()
    if n = 0 then return
    PlayChannel(m.playList, (m.playIdx + delta + n) mod n)
end sub

' ================= Filmes / Séries =================
sub OnGridSelected()
    item = m.grid.content.getChild(m.grid.itemSelected)
    if item = invalid then return
    adult = ItemIsAdult(item.description)
    if m.kind = "series"
        Navigate({ action: "push", screen: "EpisodesScreen", params: { seriesId: item.id, title: item.title, poster: item.HDPosterUrl, compact: item.description, adult: adult } })
    else
        Navigate({ action: "push", screen: "DetailsScreen", params: { item: item, adult: adult } })
    end if
end sub

' ================= Favoritos =================
sub ToggleFavorite(item as Object)
    if item = invalid or item.description = "" then return
    on = ToggleFav(m.kind, item.description)
    SetFlag(item, "fav", on)
    favNode = m.cats.content.getChild(2)
    favNode.description = LoadFavs(m.kind).Count().ToStr()
    if on then Toast("Adicionado aos favoritos") else Toast("Removido dos favoritos")
    if m.fs then ShowOsd()
end sub

' Na categoria Continuar assistindo, * remove o item da lista
sub RemoveFromCw()
    list = CurrentList()
    if m.isLive then idx = m.channels.itemFocused else idx = m.grid.itemFocused
    item = list.getChild(idx)
    if item = invalid then return
    RemoveCw(m.kind, item.description)
    m.cats.content.getChild(3).description = LoadCw(m.kind).Count().ToStr()
    SelectCategory(3)
    n = CurrentList().getChildCount()
    if n > 0
        if idx >= n then idx = n - 1
        if m.isLive then m.channels.jumpToItem = idx else m.grid.jumpToItem = idx
    else
        m.area = "cats"
        RestoreFocus()
    end if
    Toast("Removido de Continuar assistindo")
end sub

' Dica da tecla * muda dentro de Continuar assistindo
sub UpdateStarHints()
    inCw = (m.selCat = 3)
    if m.isLive
        star = "Favoritar"
        if inCw
            m.top.findNode("pvHints").hints = [{ k: "ok", t: "Assistir · tela cheia" }, { k: "star", t: "Remover da lista" }, { k: "blue", t: "Guia de programação" }, { k: "back", t: "Voltar" }]
        else
            m.top.findNode("pvHints").hints = [{ k: "ok", t: "Assistir · tela cheia" }, { k: "yellow", t: "Favoritar" }, { k: "blue", t: "Guia de programação" }, { k: "back", t: "Voltar" }]
        end if
    else
        okText = "Detalhes"
        if m.kind = "series" then okText = "Ver episódios"
        star = "Favoritar"
        if inCw then star = "Remover da lista"
        m.top.findNode("gridHints").hints = [{ k: "ok", t: okText }, { k: "star", t: star }, { k: "green", t: "Ordem: " + SortLabel() }, { k: "back", t: "Categorias" }]
    end if
end sub

sub Toast(t as String)
    lbl = m.top.findNode("count")
    if m.toastTimer = invalid
        m.toastTimer = m.top.findNode("toastTimer")
        m.toastTimer.observeField("fire", "EndToast")
    end if
    if m.toastTimer.control <> "start" then m.countText = lbl.text
    lbl.text = t
    lbl.color = "0xFFC533FF"
    m.toastTimer.control = "stop"
    m.toastTimer.control = "start"
end sub

sub EndToast()
    lbl = m.top.findNode("count")
    lbl.text = m.countText
    lbl.color = "0x6A6F7CFF"
end sub

' ================= Menu (*) =================
sub ShowMenu()
    d = CreateObject("roSGNode", "StandardMessageDialog")
    d.title = m.sectionName
    d.message = ["O que você quer fazer?"]
    btns = ["Pesquisar"]
    if m.searching then btns.Push("Limpar pesquisa")
    btns.Push("Trocar de lista")
    btns.Push("Cancelar")
    d.buttons = btns
    d.observeField("buttonSelected", "OnMenuButton")
    m.dialog = d
    m.top.getScene().dialog = d
end sub

sub OnMenuButton()
    label = m.dialog.buttons[m.dialog.buttonSelected]
    m.dialog.close = true
    if label = "Pesquisar" then OpenSearch()
    if label = "Limpar pesquisa" then ClearSearch()
    if label = "Trocar de lista" then Navigate({ action: "root" })
end sub

' ================= Estados visuais =================
sub ShowStatus(t as String, loading as Boolean)
    x = m.statusPos[0]
    y = m.statusPos[1]
    m.emptyIcon.visible = false
    m.status.text = t
    m.status.translation = [x - 280, y]
    m.status.visible = true
    m.spinner.translation = [x - 48, y - 120]
    m.spinner.visible = loading
    if loading then m.spinner.control = "start" else m.spinner.control = "stop"
end sub

sub ShowEmpty(t as String)
    ShowStatus(t, false)
    m.emptyIcon.translation = [m.statusPos[0] - 60, m.statusPos[1] - 150]
    m.emptyIcon.visible = true
end sub

sub HideStatus()
    m.status.visible = false
    m.emptyIcon.visible = false
    m.spinner.visible = false
    m.spinner.control = "stop"
end sub

' ================= Foco =================
sub FocusItems()
    m.area = "items"
    RestoreFocus()
end sub

sub RestoreFocus()
    if m.fs
        m.global.focusArea = "fs"
        m.keyTrap.setFocus(true)
        return
    end if
    if m.kbOpen
        m.global.focusArea = "kbd"
        m.kbd.setFocus(true)
        return
    end if
    m.global.focusArea = m.area
    m.top.findNode("searchBg").uri = "pkg:/images/search_box_" + m.sbW + ".png"
    m.top.findNode("pvFrame").uri = "pkg:/images/pv_frame.png"
    if m.area = "items"
        if m.isLive then m.channels.setFocus(true) else m.grid.setFocus(true)
    else if m.area = "search"
        m.top.findNode("searchBg").uri = "pkg:/images/search_box_on_" + m.sbW + ".png"
        UpdateSearchBar()
        m.keyTrap.setFocus(true)
    else if m.area = "preview"
        m.top.findNode("pvFrame").uri = "pkg:/images/pv_frame_on.png"
        m.keyTrap.setFocus(true)
    else
        m.cats.setFocus(true)
    end if
    UpdateSearchBar()
end sub

function HasItems() as Boolean
    l = CurrentList()
    return l <> invalid and l.getChildCount() > 0
end function

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press then return false
    if m.kbOpen then return true
    if m.egridOpen = true then return true
    ck = LCase(key)
    if m.isLive and (ck = "blue" or ck = "yellow")
        if m.zapOpen = true then CloseZap()
        ColorKey(ck)
        return true
    end if
    if m.isLive and m.fs and ck = "green"
        ToggleTech()
        return true
    end if
    if ck = "green" and (m.kind = "vod" or m.kind = "series")
        CycleSort()
        return true
    end if

    ' ---- Tela cheia ----
    if m.fs and m.guideOpen
        if key = "back" or key = "OK" or key = "left"
            CloseGuide()
        end if
        return true
    end if

    if m.fs and m.zapOpen = true
        ' a lista trata ▲▼ e OK; o resto fecha
        if key = "back" or key = "left" or key = "right" then CloseZap()
        return true
    end if

    if m.fs
        if key = "OK"
            ' o mesmo OK que abriu a tela cheia chega aqui também: ignora logo após entrar
            if m.fsClock <> invalid and m.fsClock.TotalMilliseconds() < 600 then return true
            OpenGuide()
            return true
        end if
        if key = "back"
            ExitFullscreen()
            return true
        else if key = "left" or key = "right"
            ' lista de canais só quando pedir
            OpenZap(0)
            return true
        else if key = "channelUp"
            Zap(1)
        else if key = "channelDown"
            Zap(-1)
        else if key = "up" or key = "down"
            ' troca direto de canal (antes abria a lista de canais a cada seta)
            if key = "up" then Zap(-1) else Zap(1)
        else if key = "options"
            ToggleFavorite(m.playList.getChild(m.playIdx))
        else
            ShowOsd()
        end if
        return true
    end if

    if key = "options" and m.area = "items" and m.selCat = 3
        RemoveFromCw()
        return true
    end if
    if key = "options"
        if m.area = "items"
            if m.isLive then ToggleFavorite(m.channels.content.getChild(m.channels.itemFocused)) else ToggleFavorite(m.grid.content.getChild(m.grid.itemFocused))
        else if m.area = "preview" and m.playList <> invalid
            ToggleFavorite(m.playList.getChild(m.playIdx))
        else
            ShowMenu()
        end if
        return true
    end if

    if m.area = "cats"
        if key = "right"
            if HasItems() then m.area = "items" else m.area = "search"
            RestoreFocus()
            return true
        end if
    else if m.area = "items"
        if key = "left"
            m.area = "cats"
            RestoreFocus()
            return true
        else if key = "up"
            m.area = "search"
            RestoreFocus()
            return true
        else if key = "right" and m.isLive
            m.area = "preview"
            RestoreFocus()
            return true
        end if
    else if m.area = "search"
        if key = "OK"
            OpenSearch()
            return true
        else if key = "down"
            if HasItems() then m.area = "items" else m.area = "cats"
            RestoreFocus()
            return true
        else if key = "left"
            m.area = "cats"
            RestoreFocus()
            return true
        else if key = "right" and m.isLive
            m.area = "preview"
            RestoreFocus()
            return true
        end if
    else if m.area = "preview"
        if key = "OK"
            if m.playList <> invalid then EnterFullscreen()
            return true
        else if key = "left"
            if HasItems() then m.area = "items" else m.area = "cats"
            RestoreFocus()
            return true
        else if key = "up" or key = "down"
            if m.playList <> invalid
                if key = "up" then Zap(-1) else Zap(1)
            end if
            return true
        end if
    end if

    ' Voltar em camadas: lista/grade -> categorias -> fecha player -> sai da seção
    if key = "back"
        if m.area = "items" and m.searching
            ClearSearch()
            return true
        else if m.area = "items" or m.area = "search"
            m.area = "cats"
            RestoreFocus()
            return true
        else if m.area = "preview"
            StopPreview()
            return true
        else if m.area = "cats" and m.catFilter <> ""
            m.catFilter = ""
            BuildCats()
            m.cats.jumpToItem = 0
            return true
        else if m.area = "cats" and m.isLive and m.playList <> invalid
            StopPreview()
            return true
        end if
    end if
    if key = "play" and m.isLive and m.playList <> invalid
        if m.video.state = "paused" then m.video.control = "resume" else m.video.control = "pause"
        return true
    end if
    if key = "back" and m.searching
        ClearSearch()
        return true
    end if
    return false
end function

' ================= Teclas coloridas e guia em grade =================
' Amarelo = favoritar · Azul = guia de programação em grade
sub ColorKey(ck as String)
    if m.fs
        if m.guideOpen then CloseGuide()
        if ck = "yellow" then ToggleFavorite(m.playList.getChild(m.playIdx)) else OpenEpgGrid(m.playList, m.playIdx)
        return
    end if
    list = invalid
    idx = 0
    if m.area = "items" and m.channels.content <> invalid
        list = m.channels.content
        idx = m.channels.itemFocused
    else if m.playList <> invalid
        list = m.playList
        idx = m.playIdx
    else if m.channels.content <> invalid
        list = m.channels.content
    end if
    if list = invalid then return
    if list.getChildCount() = 0 then return
    if ck = "yellow"
        ToggleFavorite(list.getChild(idx))
    else
        OpenEpgGrid(list, idx)
    end if
end sub

sub OpenEpgGrid(list as Object, idx as Integer)
    g = m.top.findNode("egrid")
    if m.egridObs <> true
        g.observeField("play", "OnGridPlay")
        g.observeField("preview", "OnGridPreview")
        g.observeField("closed", "OnGridClosed")
        m.egridObs = true
    end if
    m.egridList = list
    m.egridOpen = true
    HideOsd()
    m.top.findNode("fsMsgBox").visible = false
    m.top.findNode("ui").visible = false
    m.top.findNode("pvChrome").visible = false
    m.top.findNode("pvFrame").visible = false
    m.top.findNode("pvInfo").visible = false
    m.preview.visible = true
    m.preview.translation = [1280, 40]
    m.video.width = 600
    m.video.height = 338
    g.channels = list
    g.startIdx = idx
    g.visible = true
    g.open = true
    g.setFocus(true)
end sub

sub CloseEpgGrid()
    g = m.top.findNode("egrid")
    g.open = false
    g.visible = false
    m.egridOpen = false
    if m.fs and m.playList <> invalid
        EnterFullscreen()
    else
        m.fs = false
        ExitFullscreen()
    end if
end sub

function GridSameChannel(idx as Integer) as Boolean
    return m.playList <> invalid and m.playList.isSameNode(m.egridList) and m.playIdx = idx
end function

sub OnGridPreview()
    idx = m.top.findNode("egrid").preview
    if not GridSameChannel(idx) then PlayChannel(m.egridList, idx)
end sub

sub OnGridPlay()
    g = m.top.findNode("egrid")
    idx = g.play
    if not GridSameChannel(idx) then PlayChannel(m.egridList, idx)
    g.open = false
    g.visible = false
    m.egridOpen = false
    EnterFullscreen()
end sub

sub OnGridClosed()
    CloseEpgGrid()
end sub

' ================= Ordenação (tecla verde, Filmes / Séries) =================
function SortMode() as String
    if m.kind <> "vod" and m.kind <> "series" then return ""
    return GetPref("sort_" + m.kind, "")
end function

function SortLabel() as String
    md = SortMode()
    if md = "az" then return "A–Z"
    if md = "new" then return "mais recentes"
    if md = "rate" then return "melhor nota"
    return "padrão"
end function

sub CycleSort()
    order = ["", "az", "new", "rate"]
    cur = SortMode()
    nxt = ""
    for i = 0 to order.Count() - 1
        if order[i] = cur then nxt = order[(i + 1) mod order.Count()]
    end for
    SetPref("sort_" + m.kind, nxt)
    UpdateStarHints()
    ' recarrega a lista aberta já na nova ordem (favoritos e continuar assistindo mantêm a ordem própria)
    if m.searching and m.query <> invalid and m.query.Trim() <> ""
        RunSearch()
    else if m.selCat = 1 or m.selCat >= 4
        SelectCategory(m.selCat)
    end if
end sub

' Chave do canal para o histórico de falhas (id Xtream ou URL na M3U)
function ChKey(it as Object) as String
    if it.id <> "" then return it.id
    return it.url
end function

' ================= Lista de canais por cima do vídeo =================
sub OpenZap(delta as Integer)
    if m.playList = invalid then return
    n = m.playList.getChildCount()
    if n = 0 then return
    zl = m.top.findNode("zList")
    if m.zapObs <> true
        zl.observeField("itemSelected", "OnZapSelect")
        zl.observeField("itemFocused", "OnZapMove")
        m.top.findNode("zTimer").observeField("fire", "CloseZap")
        m.top.findNode("zHints").hints = [{ k: "ok", t: "Assistir" }, { k: "back", t: "Fechar" }]
        m.zapObs = true
    end if
    HideOsd()
    t = "CANAIS"
    if m.selCat >= 0 and not m.searching and m.cats.content <> invalid then t = UCase(m.cats.content.getChild(m.selCat).title)
    m.top.findNode("zTitle").text = t + "  ·  " + n.ToStr()
    if zl.content = invalid or not zl.content.isSameNode(m.playList) then zl.content = m.playList
    zl.jumpToItem = (m.playIdx + delta + n) mod n
    m.zapOpen = true
    m.global.focusArea = "items"
    m.top.findNode("zap").visible = true
    zl.setFocus(true)
    RestartZapTimer()
end sub

sub RestartZapTimer()
    t = m.top.findNode("zTimer")
    t.control = "stop"
    t.control = "start"
end sub

sub OnZapMove()
    if m.zapOpen = true then RestartZapTimer()
end sub

sub OnZapSelect()
    idx = m.top.findNode("zList").itemSelected
    CloseZap()
    if idx <> m.playIdx then PlayChannel(m.playList, idx)
end sub

sub CloseZap()
    if m.zapOpen <> true then return
    m.zapOpen = false
    m.top.findNode("zTimer").control = "stop"
    m.top.findNode("zap").visible = false
    m.keyTrap.setFocus(true)
    if m.fs then ShowOsd()
end sub

' ================= Informações técnicas (verde) =================
sub ToggleTech()
    t = m.top.findNode("tech")
    t.video = m.video
    t.open = not t.open
end sub
