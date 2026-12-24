"""Cria PDFs de exemplo: livro com sumário, foto e esquema; livro escaneado; arquivo quebrado."""
import sys, random
from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader, simpleSplit
d = sys.argv[1]
T = ("Uma noite destas, vindo da cidade para o Engenho Novo, encontrei no trem da Central um rapaz aqui do bairro, "
     "que eu conheço de vista e de chapéu. Cumprimentou-me, sentou-se ao pé de mim, falou da lua e dos ministros, e acabou recitando-me versos. ")
foto = Image.new('RGB', (600, 400))
px = foto.load()
for y in range(400):
    for x in range(600): px[x, y] = (30 + x // 5, 90 + y // 4, 200 - y // 4)
ImageDraw.Draw(foto).ellipse((380, 60, 500, 180), fill=(250, 180, 40))
esq = Image.new('RGB', (600, 400), 'white'); q = ImageDraw.Draw(esq)
q.rectangle((60, 80, 240, 200), outline='black', width=5); q.rectangle((360, 80, 540, 200), outline='red', width=5); q.line((240, 140, 360, 140), fill='black', width=5)
W, H = 420, 620
c = canvas.Canvas(f'{d}/dom.pdf', pagesize=(W, H)); c.setTitle('Dom Casmurro'); c.setAuthor('Machado de Assis')
c.setFillColorRGB(.11, .25, .33); c.rect(0, 0, W, H, fill=1); c.setFillColorRGB(.95, .85, .55); c.circle(270, 280, 80, fill=1, stroke=0)
c.setFont('Times-Bold', 46); c.drawString(40, 520, 'Dom Casmurro'); c.showPage()
for n in range(2, 12):
    if n % 3 == 2: c.bookmarkPage(f'c{n}'); c.addOutlineEntry(f'Capítulo {n // 3 + 1}', f'c{n}', 0)
    c.setFont('Times-Bold', 20); c.drawString(50, 560, f'Página {n}'); c.setFont('Times-Roman', 14); y = 525
    for l in simpleSplit(T * 2, 'Times-Roman', 14, W - 100): c.drawString(50, y, l); y -= 20
    if n == 4: c.drawImage(ImageReader(foto), 60, 60, 300, 200)
    if n == 5: c.drawImage(ImageReader(esq), 60, 60, 300, 200)
    if n == 7: c.drawString(50, 60, 'palavra-única: jabuticaba')
    c.showPage()
c.save()
c = canvas.Canvas(f'{d}/escaneado_antigo.pdf', pagesize=(W, H)); f = ImageFont.load_default(26); random.seed(1)
for n in range(3):
    im = Image.new('RGB', (840, 1240), (238, 232, 218)); q = ImageDraw.Draw(im)
    for i in range(30): q.text((90, 100 + i * 36), 'texto escaneado de um livro antigo, linha ' + str(i), fill=(50, 40, 35), font=f)
    c.drawImage(ImageReader(im), 0, 0, W, H); c.showPage()
c.save()
open(f'{d}/quebrado.pdf', 'w').write('isto não é um pdf')
