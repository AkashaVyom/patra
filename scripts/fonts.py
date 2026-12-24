"""Makes the fixed-weight fonts for the PDF engine from the variable web fonts. Needs fonttools and brotli."""
import sys, os
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
src, out = sys.argv[1:3]
JOBS = [('inter','Patra Text',[400,600]),('inter-ext','Patra Ext',[400,600]),('space-grotesk','Patra Head',[500,600]),('jetbrains-mono','Patra Code',[400]),('noto-telugu','Patra Telugu',[400,600]),('noto-devanagari','Patra Hindi',[400,600])]
for f, fam, ws in JOBS:
    for w in ws:
        t = TTFont(f'{src}/{f}.woff2'); t.flavor = None
        axes = {a.axisTag: a.defaultValue for a in t['fvar'].axes}; axes['wght'] = w
        t = instantiateVariableFont(t, axes)
        style = {400:'Regular',500:'Medium',600:'SemiBold'}[w]
        n = t['name']; n.names = [r for r in n.names if r.nameID in (0,13,14)]
        for i, v in {1:fam if w==400 else f'{fam} {style}',2:'Regular',4:f'{fam} {style}',6:f'{fam} {style}'.replace(' ',''),16:fam,17:style}.items(): n.setName(v,i,3,1,0x409)
        t['OS/2'].usWeightClass = w
        t.save(f"{out}/{fam.replace(' ','-').lower()}-{w}.ttf")
