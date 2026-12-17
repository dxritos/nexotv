// Visual do NexoTV (o mesmo da TV): escuro, roxo, tudo arredondado.
export const COR = {
  fundo: '#08090D',
  superficie: '#12141C',
  superficie2: '#191C26',
  borda: 'rgba(255,255,255,0.08)',
  texto: '#FFFFFF',
  texto2: '#B8C0D4',
  mudo: '#8A90A2',
  apagado: '#6A6F7C',
  roxo: '#7C5CFF',
  roxoClaro: '#9B85FF',
  vermelho: '#E5484D',
  aoVivo: '#FF4D6D',
  verde: '#2BB673',
  amarelo: '#FFC533',
} as const;

/** cor (#rrggbb) com transparência; clara demais (amarelo, branco) é escurecida para o texto branco continuar legível */
export function tom(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const k = Math.min(1, 190 / Math.max(1, ...c));
  return `rgba(${c.map((v) => Math.round(v * k)).join(',')},${a})`;
}

export const ESPACO = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 } as const;
export const RAIO = { sm: 10, md: 14, lg: 18, xl: 22, pilula: 999 } as const;

export const FONTE = {
  titulo: 'Poppins_600SemiBold',
  texto: 'Inter_400Regular',
  textoForte: 'Inter_600SemiBold',
} as const;
