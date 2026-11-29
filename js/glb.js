// A tiny .glb loader: just enough for models/mast.glb (meshes, node transforms, PBR colours,
// embedded base-colour and normal textures, vertex colours and skins; no animation). It avoids bundling Three's full
// GLTFLoader, so the game stays a handful of files and still works offline.

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const ARRAYS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const WRAP = { 33071: 'ClampToEdgeWrapping', 33648: 'MirroredRepeatWrapping', 10497: 'RepeatWrapping' };

/** Fetch and parse a .glb. Resolves to a THREE.Group; `userData.materials` maps material name -> material. */
export async function loadGLB(THREE, url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const buf = await res.arrayBuffer();
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error(`${url}: not a .glb`);

  // chunks: JSON first, then the binary buffer
  let json = null, bin = null;
  for (let off = 12; off < buf.byteLength;) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
    else if (type === 0x004e4942) bin = buf.slice(off + 8, off + 8 + len);
    off += 8 + len;
  }
  if (!json || !bin) throw new Error(`${url}: missing chunk`);

  const accessor = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView];
    const n = COMPONENTS[a.type], T = ARRAYS[a.componentType];
    if (v.byteStride && v.byteStride !== n * T.BYTES_PER_ELEMENT) throw new Error('interleaved buffers are not supported');
    return { array: new T(bin, (v.byteOffset || 0) + (a.byteOffset || 0), a.count * n), size: n, normalized: !!a.normalized };
  };

  // embedded images -> textures (decoded in parallel)
  const textures = await Promise.all((json.textures || []).map(async (t) => {
    const im = json.images[t.source], v = json.bufferViews[im.bufferView];
    const blob = new Blob([new Uint8Array(bin, v.byteOffset || 0, v.byteLength)], { type: im.mimeType });
    const tex = new THREE.Texture(await createImageBitmap(blob, { imageOrientation: 'none' }));
    const s = json.samplers?.[t.sampler] || {};
    tex.wrapS = THREE[WRAP[s.wrapS ?? 10497]]; tex.wrapT = THREE[WRAP[s.wrapT ?? 10497]];
    tex.flipY = false; tex.anisotropy = 4; tex.needsUpdate = true;
    return tex;
  }));

  const materials = {};
  const mats = (json.materials || []).map((m) => {
    const pbr = m.pbrMetallicRoughness || {}, c = pbr.baseColorFactor || [1, 1, 1, 1];
    const e = m.emissiveFactor || [0, 0, 0];
    const strength = m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
    const mat = new THREE.MeshStandardMaterial({
      name: m.name,
      color: new THREE.Color().setRGB(c[0], c[1], c[2]), // glTF colours are linear, like Three's working space
      metalness: pbr.metallicFactor ?? 1,
      roughness: pbr.roughnessFactor ?? 1,
      emissive: new THREE.Color().setRGB(e[0], e[1], e[2]),
      emissiveIntensity: strength,
    });
    const bt = pbr.baseColorTexture;
    if (bt) { mat.map = textures[bt.index].clone(); mat.map.colorSpace = THREE.SRGBColorSpace; mat.map.needsUpdate = true; }
    if (m.alphaMode === 'MASK') mat.alphaTest = m.alphaCutoff ?? 0.5;          // hair cards, eyelashes
    else if (m.alphaMode === 'BLEND') { mat.transparent = true; mat.alphaTest = 0.2; mat.opacity = c[3] ?? 1; } // keeps depth: no sorting artefacts in hair
    if (m.doubleSided) mat.side = THREE.DoubleSide;
    const nt = m.normalTexture;
    if (nt) { // no tangents in the file: Three derives them per pixel, which needs the green channel flipped
      mat.normalMap = textures[nt.index].clone(); mat.normalMap.colorSpace = THREE.NoColorSpace; mat.normalMap.needsUpdate = true;
      const k = nt.scale ?? 1; mat.normalScale.set(k, -k);
    }
    materials[m.name] = mat;
    return mat;
  });
  const fallback = new THREE.MeshStandardMaterial();

  const meshes = (json.meshes || []).map((m) => m.primitives.map((p) => {
    const g = new THREE.BufferGeometry();
    const pos = accessor(p.attributes.POSITION);
    g.setAttribute('position', new THREE.BufferAttribute(pos.array, pos.size));
    if (p.attributes.NORMAL !== undefined) { const nrm = accessor(p.attributes.NORMAL); g.setAttribute('normal', new THREE.BufferAttribute(nrm.array, nrm.size)); }
    if (p.attributes.TEXCOORD_0 !== undefined) { const uv = accessor(p.attributes.TEXCOORD_0); g.setAttribute('uv', new THREE.BufferAttribute(uv.array, 2, uv.normalized)); }
    let vc = false;
    if (p.attributes.COLOR_0 !== undefined) { const c = accessor(p.attributes.COLOR_0); g.setAttribute('color', new THREE.BufferAttribute(c.array, c.size, c.normalized)); vc = true; }
    const skinned = p.attributes.JOINTS_0 !== undefined;
    if (skinned) {
      const j = accessor(p.attributes.JOINTS_0), w = accessor(p.attributes.WEIGHTS_0);
      g.setAttribute('skinIndex', new THREE.BufferAttribute(j.array, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(w.array, 4, w.normalized));
    }
    if (p.indices !== undefined) g.setIndex(new THREE.BufferAttribute(accessor(p.indices).array, 1));
    if (p.attributes.NORMAL === undefined) g.computeVertexNormals();
    g.computeBoundingSphere();
    let mat = p.material !== undefined ? mats[p.material] : fallback;
    if (vc) { // glTF: base colour = factor x texture x COLOR_0
      const key = '__vc';
      mat = mat[key] || (mat[key] = Object.assign(mat.clone(), { vertexColors: true }));
      if (mat.name) materials[mat.name] = mat;
    }
    return skinned ? new THREE.SkinnedMesh(g, mat) : new THREE.Mesh(g, mat);
  }));

  const objs = [];
  const build = (i) => {
    const n = json.nodes[i], o = new THREE.Group();
    objs[i] = o;
    o.name = n.name || '';
    if (n.matrix) o.matrix.fromArray(n.matrix), o.matrix.decompose(o.position, o.quaternion, o.scale);
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    if (n.mesh !== undefined) for (const mesh of meshes[n.mesh]) o.add(mesh.clone());
    for (const c of n.children || []) o.add(build(c));
    return o;
  };
  const root = new THREE.Group();
  const scn = json.scenes[json.scene ?? 0];
  for (const i of scn.nodes) root.add(build(i));
  // skins: bind each skinned mesh to its joints in the pose the file was saved in
  root.updateMatrixWorld(true);
  (json.nodes || []).forEach((n, i) => {
    if (n.skin === undefined || !objs[i]) return;
    const sk = json.skins[n.skin], ibm = accessor(sk.inverseBindMatrices).array;
    const bones = sk.joints.map((j) => objs[j]);
    const inv = sk.joints.map((_, k) => new THREE.Matrix4().fromArray(ibm, k * 16));
    for (const m of objs[i].children) if (m.isSkinnedMesh) m.bind(new THREE.Skeleton(bones, inv), m.matrixWorld);
  });
  root.userData.materials = materials;
  return root;
}
