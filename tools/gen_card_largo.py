# Cards deitados da Home do app de celular/PC (mobile/assets/wcard_*.png): recorta o desenho do centro das artes
# em pé de art/ na proporção do card (~2,2:1), sem esticar nem dar zoom. python3 tools/gen_card_largo.py
from PIL import Image
import os
ROOT = os.path.join(os.path.dirname(__file__), '..')
ART, OUT = os.path.join(ROOT, 'art'), os.path.join(ROOT, 'mobile', 'assets')
W, H = 1100, 500  # 2,2:1

def largo(src, dst, cy=0.5):
    """Desenho inteiro (altura toda do grupo de telas/ícones) à direita; as laterais continuam o fundo da arte."""
    from PIL import ImageFilter
    im = Image.open(os.path.join(ART, src)).convert('RGB')
    w, h = im.size
    m = int(w * 0.035)            # tira a moldura arredondada da arte
    ch = int(h * 0.47)            # altura do grupo de telas e ícones
    y0 = int(h * cy - ch / 2)
    grupo = im.crop((m, y0, w - m, y0 + ch))
    gw = int(grupo.width * H / grupo.height)
    grupo = grupo.resize((gw, H), Image.LANCZOS)
    fundo = grupo.resize((W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(60))
    fundo.paste(grupo, (W - gw, 0))
    # emenda suave entre o fundo e o desenho
    mask = Image.new('L', (gw, H), 255)
    for x in range(min(120, gw)):
        for_y = int(255 * x / 120)
        mask.paste(for_y, (x, 0, x + 1, H))
    base = grupo.resize((W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(60))
    base.paste(grupo, (W - gw, 0), mask)
    base.save(os.path.join(OUT, dst), optimize=True)

largo('card_live.webp', 'wcard_live.png')
largo('card_vod.webp', 'wcard_vod.png')
largo('card_series.webp', 'wcard_series.png')
print('ok')
