"""Ejecutar desde el frontend. Python 3.12, sin paquetes externos."""
import argparse,hashlib,shutil
from pathlib import Path
P=Path(__file__).resolve().parent
ORIGINALES={'src/components/calculosMEE.js': None, 'src/components/charts/ExtraccionesVsPermitidoChart.jsx': 'b6ebad08269dd37a062b39b9043df2dec67705a6c4ab75c0c8b8a9a27b1d3caf', 'src/components/sidebars/DerechosTab.jsx': 'f40685b695f0c17383850f5147af64aaa384d978f52da347b25201bf837db176'}
def firma(f):
    return hashlib.sha256(f.read_bytes().replace(b'\r\n',b'\n')).hexdigest() if f.is_file() else None
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--frontend',type=Path,default=Path.cwd())
    grupo=parser.add_mutually_exclusive_group()
    grupo.add_argument('--aplicar',action='store_true')
    grupo.add_argument('--restaurar',action='store_true')
    a=parser.parse_args()
    root=a.frontend.resolve()
    if not (root/'package.json').is_file() or root==P: raise SystemExit('Ejecuta desde frontend-aguas-main.')
    backup=P/'respaldo'
    for k,h in ORIGINALES.items():
        destino=root/k
        if not (P/k).is_file() or destino.is_symlink() or not destino.resolve().is_relative_to(root):
            raise SystemExit('Revisa la ruta '+k)
        if firma(destino)!=(firma(P/k) if a.restaurar else h):
            raise SystemExit('Versión distinta o archivo ya instalado. No se sobrescribe '+k)
        if a.restaurar and h and firma(backup/k)!=h: raise SystemExit('Respaldo incorrecto '+k)
    if not a.aplicar and not a.restaurar:
        print('Archivos compatibles. Para instalar añade --aplicar.')
        return
    if a.aplicar:
        if backup.exists():raise SystemExit('Ya existe respaldo. Guarda esa carpeta y extrae una copia limpia del paquete.')
        for k,h in ORIGINALES.items():
            if h:
                (backup/k).parent.mkdir(parents=True,exist_ok=True)
                shutil.copy2(root/k,backup/k)
    for k,h in ORIGINALES.items():
        if a.restaurar and h is None: (root/k).unlink()
        else: shutil.copy2((backup if a.restaurar else P)/k,root/k)
    print('Restauración completa.' if a.restaurar else 'WEB09C instalado. Conserva la carpeta WEB09C con su respaldo.')
if __name__=='__main__': main()
