#!/usr/bin/env python3
"""Deterministic catalog generator for WhiskyBoss Distillery + IB #1007.
Every catalog is consumed by modules/catalog-explorer.js (search/sample/
stats) and domain modules. Fictional distilleries/brands only.
Rows unique by construction (index/combinatorial), compact JSON.
Usage: gen_catalogs.py [extra_labels_rows]
"""
import hashlib, json, os, sys

ROOT = os.path.join(os.path.dirname(__file__), '..', 'data')
os.makedirs(ROOT, exist_ok=True)

def h(i, salt):
    return int(hashlib.md5(f'{salt}:{i}'.encode()).hexdigest()[:8], 16)

def f(i, salt, lo=0.0, hi=1.0):
    return round(lo + (h(i, salt) % 100000) / 100000 * (hi - lo), 4)

REGIONS = ['Speyside-style','Islay-style','Highland-style','Lowland-style',
           'Campbeltown-style','Island-style','Taiwan-style','Japanese-style']
CASK_TYPES = ['First-fill bourbon barrel','Refill bourbon barrel',
              'First-fill sherry butt','Refill sherry butt','Port pipe',
              'Virgin oak cask','Wine barrique','Mizunara-style oak']
# Fictional distillery name parts (invented; no real trademarks)
NAME_A = 'Glen Ard Ben Loch Dun Craig Bal Strath Aber Kil Inver Tor Blair Drum Fin Lag Port Auch Ban Card Dal Edra Fetter Glassa Knock Long Mac Roth Tam Tom'.split()
NAME_B = 'more fiddich livet morangie farclas dronach lassa ross shire haven moor field stone bridge falls burn glen vale crest hollow ridge shore cliff isle bay'.split()
BARLEY = ['Concerto-style','Golden Promise-style','Bere heritage','Rye-malted blend','Peated malt','Chocolate malt']
YEAST = ['Distillers M-style','Fruity ester bomb','Brewers ale','Wild ambient','Clean neutral']
COMPOUNDS = ['ester','aldehyde','lactone','phenol','vanillin','tannin','sulfur','acid','alcoholHeat','sugarSweet']
NOTE_A = 'honey vanilla peat smoke apple pear citrus oak leather tobacco coffee chocolate caramel toffee almond hazelnut ginger cinnamon clove fig raisin plum apricot melon banana coconut fudge biscuit malt brine iodine medicinal floral heather grass hay straw wax oil'.split()
NOTE_B = 'drizzle whisper burst wave hint trace kiss storm cloud veil thread ribbon echo glow shadow spark tide breeze ember crystal velvet silk smoke mist dawn dusk harvest orchard cellar warehouse cooperage'.split()
OAK = ['American white oak','European oak','Mizunara-style oak','Chestnut','Acacia','Cherry wood']
WINE = ['bourbon','oloroso sherry','PX sherry','port','madeira','sauternes','red wine','rum','cognac','virgin']
SERIES = ['Boss Cask Series','Golden Dram Collection','Warehouse No.9','Single Cask Reserve','Founder Selection','Midnight Malt','Harbour Lights','Old Ledger']
LABEL_STYLE = ['classic serif','minimal modern','vintage ledger','art deco','coastal','highland crest','noir','botanical']

def distillery(i):
    return NAME_A[i % len(NAME_A)] + NAME_B[(i // len(NAME_A)) % len(NAME_B)] + \
        ('' if i < len(NAME_A)*len(NAME_B) else ' ' + str(i // (len(NAME_A)*len(NAME_B))))

def write_catalog(cid, title, fields, n, rowfn):
    path = os.path.join(ROOT, f'catalog-{cid}.js')
    with open(path, 'w') as fh:
        fh.write("window.DISTILLERY_CATALOGS=window.DISTILLERY_CATALOGS||{};\n")
        fh.write(f"window.DISTILLERY_CATALOGS['{cid}']={{title:{json.dumps(title)},fields:{json.dumps(fields)},rows:[\n")
        for i in range(n):
            fh.write(json.dumps(rowfn(i), separators=(',', ':')) + ',\n')
        fh.write(']};\n')
    print(cid, n, os.path.getsize(path))

def main():
    extra = int(sys.argv[1]) if len(sys.argv) > 1 else 0
    write_catalog('barley-yeast', 'Barley & Yeast Library',
        ['id','barley','yeast','extract','esterPotential','tempOptC','washAbv','costPerTonne'],
        650000,
        lambda i: [i, BARLEY[i % len(BARLEY)], YEAST[(i//len(BARLEY)) % len(YEAST)],
                   f(i,'ex',0.7,0.86), f(i,'ep',0.2,1), int(f(i,'to',18,34)),
                   f(i,'wa',6,11), int(f(i,'ct',280,720))])
    write_catalog('cask-market', 'Cask Market Listings',
        ['id','distillery','region','caskType','ageYears','volumeL','quality','priceGBP','peatPpm'],
        1150000,
        lambda i: [i, distillery(i), REGIONS[i % len(REGIONS)],
                   CASK_TYPES[(i//len(REGIONS)) % len(CASK_TYPES)],
                   int(f(i,'age',3,45)), [200,225,250,480,500,550][i % 6],
                   int(f(i,'q',45,98)), int(f(i,'pr',900,240000)),
                   int(f(i,'peat',0,60)) if i % len(REGIONS) == 1 else int(f(i,'peat',0,8))])
    write_catalog('distilleries', 'Fictional Distilleries',
        ['id','name','region','founded','stills','capacityLitres','houseFruit','housePeat','reputation'],
        700000,
        lambda i: [i, distillery(i*7+3), REGIONS[i % len(REGIONS)], int(f(i,'fd',1820,2024)),
                   2 + i % 12, int(f(i,'cap',200000,12000000)), f(i,'hf'), f(i,'hp'),
                   int(f(i,'rep',30,99))])
    write_catalog('compounds', 'Flavor Compound Library',
        ['id','compound','family','thresholdPpb','volatility','polarity','source','intensity'],
        750000,
        lambda i: [i, COMPOUNDS[i % len(COMPOUNDS)],
                   ['fruity','green','creamy','smoky','sweet','woody','funky','sour','hot','malty'][i % 10],
                   int(f(i,'th',1,9000)), f(i,'vo'), f(i,'po',-1,1),
                   ['fermentation','distillation','oak','peat','oxidation'][i % 5], f(i,'in',0,2)])
    write_catalog('tasting-lexicon', 'Tasting Note Lexicon',
        ['id','note','family','intensity','valence','compound'],
        800000,
        lambda i: [i, NOTE_A[i % len(NOTE_A)] + ' ' + NOTE_B[(i//len(NOTE_A)) % len(NOTE_B)],
                   ['nose','palate','finish'][i % 3], f(i,'ti',0,2), f(i,'tv',-1,1),
                   COMPOUNDS[i % len(COMPOUNDS)]])
    write_catalog('cooperage', 'Cooperage & Oak',
        ['id','oak','previousFill','toast','char','sizeL','extractionRate','costGBP'],
        650000,
        lambda i: [i, OAK[i % len(OAK)], WINE[(i//len(OAK)) % len(WINE)],
                   ['light','medium','medium-plus','heavy'][i % 4], i % 5,
                   [190,200,225,250,480,500,550][i % 7], f(i,'er',0.3,1.4),
                   int(f(i,'cc',120,2400))])
    write_catalog('vintages', 'Historical Vintages & Releases',
        ['id','distillery','vintage','ageYears','caskType','abv','bottles','score','priceGBP'],
        900000,
        lambda i: [i, distillery(i*13+5), int(f(i,'vy',1950,2023)), int(f(i,'va',3,55)),
                   CASK_TYPES[i % len(CASK_TYPES)], f(i,'abv',40,64), int(f(i,'bt',60,12000)),
                   int(f(i,'sc',62,99)), int(f(i,'vp',35,45000))])
    write_catalog('auctions', 'Auction Records',
        ['id','series','ageYears','hammerGBP','bidders','year','region','score'],
        750000,
        lambda i: [i, SERIES[i % len(SERIES)], int(f(i,'aa',5,55)),
                   int(f(i,'hp',40,120000)), int(f(i,'bd',1,60)), int(f(i,'ay',2005,2026)),
                   REGIONS[i % len(REGIONS)], int(f(i,'as',65,99))])
    write_catalog('labels', 'Label Design Assets',
        ['id','style','series','hue','contrast','presentation','paper','foil'],
        600000 + extra,
        lambda i: [i, LABEL_STYLE[i % len(LABEL_STYLE)], SERIES[(i//len(LABEL_STYLE)) % len(SERIES)],
                   h(i,'hue') % 360, f(i,'con'), f(i,'pre'),
                   ['laid','cotton','kraft','gloss','matte'][i % 5],
                   ['gold','copper','silver','none','black'][i % 5]])
    write_catalog('regions-climate', 'Regions & Warehouse Climate',
        ['id','region','tempC','humidity','rainMm','altitudeM','waterHardness','peatPpm'],
        700000,
        lambda i: [i, REGIONS[i % len(REGIONS)], f(i,'tc',4,26), f(i,'hu',0.45,0.95),
                   int(f(i,'rn',600,3200)), int(f(i,'al',0,900)), int(f(i,'wh',10,320)),
                   int(f(i,'pp',0,60)) if i % len(REGIONS) == 1 else int(f(i,'pp',0,10))])

if __name__ == '__main__':
    main()
