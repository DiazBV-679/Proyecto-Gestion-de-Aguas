"""Ejecutar desde el frontend. Python 3.12, sin paquetes externos."""
import argparse,hashlib,shutil
from pathlib import Path
P=Path(__file__).resolve().parent
ORIGINALES={'src/components/calculosMEE.js': '58fd5402bf5308e87622dc083d12b34b5d1ad61c2a5b3010faf38c66706ce640', 'src/components/charts/ExtraccionesVsPermitidoChart.jsx': '22be4656e00be93bd407560fed708421df3dbf63cbc0829efc3920511e88afaf', 'src/components/sidebars/DerechosTab.jsx': 'e856c79d8666b604a1417e5bba60c1f36726575be395f7b2b23491cda8eada0c'}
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
    print('Restauración completa.' if a.restaurar else 'WEB09D instalado. Conserva la carpeta WEB09D con su respaldo.')
if __name__=='__main__': main()
