// Sinopse com "Ver mais": mostra poucas linhas e abre o texto completo no próprio lugar.
import { useState } from 'react';
import { Pressable, Text, type TextStyle } from 'react-native';
import { COR, FONTE } from '@/lib/tema';

export default function Sinopse({ texto, linhas = 3, estilo, porLinha = 52 }: { texto: string; linhas?: number; estilo: TextStyle; porLinha?: number }) {
  const [aberta, setAberta] = useState(false);
  const [cortada, setCortada] = useState<boolean | null>(null); // null = ainda não mediu (usa o tamanho do texto)
  const longa = cortada ?? texto.length > porLinha * linhas;
  return (
    <>
      <Text
        style={estilo}
        numberOfLines={aberta ? undefined : linhas}
        onTextLayout={(e) => { if (!aberta && cortada == null) setCortada(e.nativeEvent.lines.length > linhas || texto.length > porLinha * linhas * 1.15); }}
      >{texto}</Text>
      {longa ? (
        <Pressable onPress={() => setAberta((a) => !a)} hitSlop={8} style={{ alignSelf: 'flex-start', marginTop: 4 }}>
          <Text style={{ fontFamily: FONTE.titulo, fontSize: 11.5, color: COR.roxoClaro }}>{aberta ? 'Ver menos' : 'Ver mais'}</Text>
        </Pressable>
      ) : null}
    </>
  );
}
