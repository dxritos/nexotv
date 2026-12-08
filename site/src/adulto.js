// O que cada app considera adulto pelo nome da categoria (cópias fiéis; se mudar lá, mude aqui):
// celular/PC: mobile/lib/xtream.ts adulto() · TV: components/Utils.brs IsAdultName()
export const adultoCelular = (nome) => /(\+\s?18(?!\d)|(^|\D)18\s?\+|adult|xxx|porn|hot\b|sexy|er[oó]tic|playboy|hentai|brasileirinhas)/i.test(nome);
const CHAVES_TV = ['adult', 'xxx', '+18', '18+', 'porn', 'erotic', 'erótic', 'sexy', 'playboy', 'hentai', 'for adults', 'conteudo adulto', 'conteúdo adulto'];
export const adultoTv = (nome) => { const n = String(nome).toLowerCase(); return CHAVES_TV.some((k) => n.includes(k)); };
// parece adulto mas nenhum app reconhece sozinho (sugestão para bloquear no painel)
export const suspeita = (nome) => /(18|adult|sex|nud|xx|hot|caliente|privad|onlyfans|lesb|gay|milf|amador|amateur|swing|fetish|porno|putaria|safad|rabud|novinha)/i.test(nome);
