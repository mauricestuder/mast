"""Shrink a Blender-exported .glb for the game (Python 3, standard library only).

    python3 tools/slim_glb.py models/mast.glb

- drops NORMAL (js/glb.js recomputes them: split vertices stay flat, shared ones smooth)
- stores COLOR_0 as normalized unsigned bytes (RGBA) instead of 32-bit floats
Everything else is copied unchanged. The file is rewritten in place.
"""
import json, struct, sys
from array import array

FLOAT, UBYTE = 5126, 5121
COMPONENTS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
SIZES = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}


def main(path):
    data = open(path, 'rb').read()
    magic, version, _ = struct.unpack_from('<III', data, 0)
    assert magic == 0x46546C67 and version == 2, 'not a glTF 2 .glb'
    jlen, _ = struct.unpack_from('<II', data, 12)
    j = json.loads(data[20:20 + jlen])
    blen, _ = struct.unpack_from('<II', data, 20 + jlen)
    bin_ = data[28 + jlen:28 + jlen + blen]

    def raw(acc):
        v = j['bufferViews'][acc['bufferView']]
        start = v.get('byteOffset', 0) + acc.get('byteOffset', 0)
        n = acc['count'] * COMPONENTS[acc['type']] * SIZES[acc['componentType']]
        assert not v.get('byteStride') or v['byteStride'] == COMPONENTS[acc['type']] * SIZES[acc['componentType']]
        return bin_[start:start + n]

    # decide the new bytes of every accessor we keep
    payload = {}
    for m in j['meshes']:
        for p in m['primitives']:
            p['attributes'].pop('NORMAL', None)
            c = p['attributes'].get('COLOR_0')
            if c is not None and j['accessors'][c]['componentType'] == FLOAT:
                acc = j['accessors'][c]
                src = array('f'); src.frombytes(raw(acc))
                k = COMPONENTS[acc['type']]
                out = bytearray()
                for i in range(acc['count']):
                    px = [min(255, max(0, round(src[i * k + e] * 255))) for e in range(k)]
                    out += bytes(px + [255] * (4 - k))
                payload[c] = bytes(out)
                acc.update(componentType=UBYTE, type='VEC4', normalized=True)
                acc.pop('min', None); acc.pop('max', None)

    used = set()
    for m in j['meshes']:
        for p in m['primitives']:
            used.update(p['attributes'].values())
            if 'indices' in p: used.add(p['indices'])

    # rebuild the binary chunk: one bufferView per kept accessor, plus the images
    new_bin = bytearray(); views = []
    def add_view(b, target=None):
        while len(new_bin) % 4: new_bin.append(0)
        v = {'buffer': 0, 'byteOffset': len(new_bin), 'byteLength': len(b)}
        if target: v['target'] = target
        new_bin.extend(b); views.append(v); return len(views) - 1

    remap = {}
    for i, acc in enumerate(j['accessors']):
        if i not in used: continue
        b = payload.get(i) or raw(acc)
        target = 34963 if any(p.get('indices') == i for m in j['meshes'] for p in m['primitives']) else 34962
        acc['bufferView'] = add_view(b, target); acc.pop('byteOffset', None)
        remap[i] = len(remap)
    j['accessors'] = [a for i, a in enumerate(j['accessors']) if i in used]
    for m in j['meshes']:
        for p in m['primitives']:
            p['attributes'] = {k: remap[v] for k, v in p['attributes'].items()}
            if 'indices' in p: p['indices'] = remap[p['indices']]
    for im in j.get('images', []):
        v = j['bufferViews'][im['bufferView']]
        im['bufferView'] = add_view(bin_[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']])
    j['bufferViews'] = views
    while len(new_bin) % 4: new_bin.append(0)
    j['buffers'] = [{'byteLength': len(new_bin)}]

    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    total = 12 + 8 + len(js) + 8 + len(new_bin)
    out = struct.pack('<III', 0x46546C67, 2, total) + struct.pack('<II', len(js), 0x4E4F534A) + js \
        + struct.pack('<II', len(new_bin), 0x004E4942) + bytes(new_bin)
    open(path, 'wb').write(out)
    print(f'{path}: {len(data) / 1e6:.2f} MB -> {len(out) / 1e6:.2f} MB')


if __name__ == '__main__':
    main(sys.argv[1])
