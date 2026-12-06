' Lê o catálogo guardado (cachefs) de cada seção, sem baixar nada novo:
' títulos de favoritos/continuar/recentes de outras listas -> compacto desta lista (ou "" se não tem)
sub init()
    m.top.functionName = "ExecHome"
end sub

sub ExecHome()
    m.c = m.top.creds
    m.SEP = Chr(1)
    if m.c = invalid or m.c.dns = invalid or S(m.c.mode) <> "xtream"
        m.top.done = true
        return
    end if
    cur = ListId()
    ' ---- o que procurar ----
    want = {}
    for each kind in ["live", "vod", "series"]
        for each name in ["fav_", "cw_"]
            for each e in LoadGList(name + kind)
                if e[0] <> cur then want[kind + "|" + NormT(TitleOf(e[1]))] = true
            end for
        end for
    end for
    for each r in LoadRecent()
        if r.l <> invalid and S(r.l) <> cur then want[S(r.k) + "|" + NormT(S(r.t))] = true
    end for
    resPath = "tmp:/res_" + cur + ".json"
    res = ParseJson(ReadAsciiFile(resPath))
    if type(res) <> "roAssociativeArray" then res = {}

    hid = {}
    for each kind in ["live", "vod", "series"]
        m.kind = kind
        hidden = HiddenCatIds(kind)
        hid[kind] = hidden
        needRes = false
        for each k in want
            if Left(k, Len(kind) + 1) = kind + "|" then needRes = true
        end for
        if needRes
            list = LoadAllCache()
            if list <> invalid
                found = {}
                for each it in list
                    n = kind + "|" + NormT(TitleOf(it))
                    if want[n] = true and found[n] = invalid
                        f = it.Split(m.SEP)
                        if not (f.Count() > 6 and hidden[f[6]] = true) then found[n] = it
                    end if
                end for
                for each k in want
                    if Left(k, Len(kind) + 1) = kind + "|"
                        if found[k] <> invalid then res[k] = found[k] else res[k] = ""
                    end if
                end for
            end if
        end if
    end for
    WriteFresh(resPath, FormatJson(res))
    ' categorias escondidas (adulto / bloqueadas): a Home tira esses itens do histórico
    WriteFresh("tmp:/hid_" + cur + ".json", FormatJson(hid))
    m.top.result = { id: cur, res: res, hid: hid }
    m.top.done = true
end sub

' Categorias adultas (sempre fora das sugestões/histórico) e bloqueadas no painel
function HiddenCatIds(kind as String) as Object
    out = {}
    j = HttpJsonC(XtBase() + "&action=get_" + kind + "_categories")
    if type(j) = "roArray"
        for each c in j
            if IsAdultName(S(c.category_name)) then out[S(c.category_id)] = true
        end for
    end if
    for each k in BlockedCats(kind)
        out[k] = true
    end for
    return out
end function

sub WriteFresh(path as String, txt as String)
    DeleteFile(path)
    WriteAsciiFile(path, txt)
end sub
