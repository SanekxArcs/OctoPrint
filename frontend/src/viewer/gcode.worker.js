/*
 * G-code parser for the 3D preview, runs in a Web Worker.
 *
 * In:  {url, size, filamentDiameter}
 * Out: {type: "progress", pct} ... then {type: "done", ...typed arrays} or {type: "error", message}
 *
 * Extrusion segments are kept in file order, so "everything up to layer N" and
 * "everything printed so far" are both a prefix of the arrays.
 */

// Feature types. Keep in sync with FEATURES in scene.ts.
const T = {
    OTHER: 0,
    EXT_PERIMETER: 1,
    PERIMETER: 2,
    OVERHANG: 3,
    INFILL: 4,
    SOLID: 5,
    TOP: 6,
    BRIDGE: 7,
    GAP: 8,
    SKIRT: 9,
    SUPPORT: 10,
    SUPPORT_IFACE: 11,
    WIPE: 12,
    IRONING: 13
};

const TYPE_NAMES = {
    // PrusaSlicer / SuperSlicer / OrcaSlicer / Bambu
    "external perimeter": T.EXT_PERIMETER,
    "outer wall": T.EXT_PERIMETER,
    perimeter: T.PERIMETER,
    "inner wall": T.PERIMETER,
    "overhang perimeter": T.OVERHANG,
    "overhang wall": T.OVERHANG,
    "internal infill": T.INFILL,
    "sparse infill": T.INFILL,
    "solid infill": T.SOLID,
    "internal solid infill": T.SOLID,
    "top solid infill": T.TOP,
    "top surface": T.TOP,
    "bottom surface": T.SOLID,
    "bridge infill": T.BRIDGE,
    "internal bridge infill": T.BRIDGE,
    "gap fill": T.GAP,
    "skirt": T.SKIRT,
    "skirt/brim": T.SKIRT,
    brim: T.SKIRT,
    "support material": T.SUPPORT,
    support: T.SUPPORT,
    "support material interface": T.SUPPORT_IFACE,
    "support interface": T.SUPPORT_IFACE,
    "wipe tower": T.WIPE,
    "prime tower": T.WIPE,
    ironing: T.IRONING,
    // Cura
    "wall-outer": T.EXT_PERIMETER,
    "wall-inner": T.PERIMETER,
    fill: T.INFILL,
    skin: T.SOLID,
    "support-interface": T.SUPPORT_IFACE,
    "prime-tower": T.WIPE
};

function typeFromName(name) {
    const t = TYPE_NAMES[name.trim().toLowerCase()];
    return t === undefined ? T.OTHER : t;
}

function grow(arr, need) {
    if (need <= arr.length) return arr;
    let n = arr.length * 2;
    while (n < need) n *= 2;
    const out = new arr.constructor(n);
    out.set(arr);
    return out;
}

self.onmessage = async (ev) => {
    try {
        await parse(ev.data);
    } catch (e) {
        self.postMessage({type: "error", message: String((e && e.message) || e)});
    }
};

async function parse({url, size, filamentDiameter}) {
    const filArea = Math.PI * Math.pow((filamentDiameter || 1.75) / 2, 2);

    // Extrusion segments
    let ePos = new Float32Array(6 * 65536);
    let eType = new Uint8Array(65536);
    let eWidth = new Float32Array(65536);
    let eLayer = new Uint32Array(65536);
    let eOffset = new Float64Array(65536);
    let eN = 0;

    // Travel segments
    let tPos = new Float32Array(6 * 65536);
    let tLayer = new Uint32Array(65536);
    let tN = 0;

    // Layers
    const layerZ = [];
    const layerH = [];

    // Machine state
    let absXYZ = true;
    let absE = true;
    let eModeRel = false; // M83 survives G90 (Marlin behaviour)
    let x = 0, y = 0, z = 0, e = 0;
    let type = T.OTHER;
    let commentWidth = 0;
    let commentHeight = 0;
    let layer = -1;
    let curLayerZ = NaN;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let filamentUsed = 0;
    let lineNo = 0;

    // Layers. If the slicer writes layer markers (;LAYER_CHANGE, ;LAYER:n, ; CHANGE_LAYER)
    // they define the layers; otherwise a new layer starts whenever extrusion happens at a new Z.
    // Markers matter for ramped / spiral moves where Z changes inside a layer.
    let markerMode = false;
    let heightFromComment = false; // current layer's height came from a ;HEIGHT: comment

    function pushLayer(zz) {
        layer++;
        curLayerZ = zz;
        layerZ.push(zz);
        layerH.push(NaN);
        heightFromComment = false;
        if (!isNaN(zz)) settleHeight();
    }

    function settleHeight() {
        if (!isNaN(layerH[layer])) return;
        const prevZ = layer > 0 ? layerZ[layer - 1] : 0;
        let h = commentHeight > 0 ? commentHeight : curLayerZ - (isNaN(prevZ) ? 0 : prevZ);
        if (!(h > 0.01 && h < 2)) h = 0.2;
        layerH[layer] = h;
    }

    function markerLayer() {
        if (!markerMode) {
            markerMode = true;
            if (layer >= 0) {
                // Everything before the first marker (start G-code, purge line) joins the first layer.
                eLayer.fill(0, 0, eN);
                tLayer.fill(0, 0, tN);
                layerZ.length = 0;
                layerH.length = 0;
                layer = -1;
            }
        }
        pushLayer(NaN);
    }

    function markerZ(zz) {
        if (!markerMode || layer < 0 || !(zz >= 0)) return;
        if (isNaN(layerZ[layer])) {
            layerZ[layer] = zz;
            curLayerZ = zz;
            settleHeight();
        }
    }

    function markerHeight(h) {
        commentHeight = h;
        if (markerMode && layer >= 0 && !heightFromComment && h > 0.01 && h < 2) {
            layerH[layer] = h;
            heightFromComment = true;
        }
    }

    function ensureLayer(zz) {
        if (markerMode) {
            if (layer < 0) pushLayer(zz);
            else if (isNaN(layerZ[layer])) markerZ(zz);
            return;
        }
        if (layer < 0 || Math.abs(zz - curLayerZ) > 1e-4) pushLayer(zz);
    }

    function addExtrusion(x0, y0, z0, x1, y1, z1, de, offset) {
        ensureLayer(z1);
        const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (len < 1e-5) return;
        let w = commentWidth;
        if (!(w > 0)) {
            const h = layerH[layer];
            w = (de * filArea) / len / h;
        }
        if (!(w > 0.05)) w = 0.05;
        if (w > 2) w = 2;

        if (eN + 1 > eType.length) {
            const need = eN + 1;
            ePos = grow(ePos, need * 6);
            eType = grow(eType, need);
            eWidth = grow(eWidth, need);
            eLayer = grow(eLayer, need);
            eOffset = grow(eOffset, need);
        }
        const p = eN * 6;
        ePos[p] = x0; ePos[p + 1] = y0; ePos[p + 2] = z0;
        ePos[p + 3] = x1; ePos[p + 4] = y1; ePos[p + 5] = z1;
        eType[eN] = type;
        eWidth[eN] = w;
        eLayer[eN] = layer;
        eOffset[eN] = offset;
        eN++;

        if (x1 < minX) minX = x1; if (x1 > maxX) maxX = x1;
        if (y1 < minY) minY = y1; if (y1 > maxY) maxY = y1;
        if (z1 < minZ) minZ = z1; if (z1 > maxZ) maxZ = z1;
        if (x0 < minX) minX = x0; if (x0 > maxX) maxX = x0;
        if (y0 < minY) minY = y0; if (y0 > maxY) maxY = y0;
    }

    function addTravel(x0, y0, z0, x1, y1, z1) {
        if (tN + 1 > tLayer.length) {
            tPos = grow(tPos, (tN + 1) * 6);
            tLayer = grow(tLayer, tN + 1);
        }
        const p = tN * 6;
        tPos[p] = x0; tPos[p + 1] = y0; tPos[p + 2] = z0;
        tPos[p + 3] = x1; tPos[p + 4] = y1; tPos[p + 5] = z1;
        tLayer[tN] = Math.max(layer, 0);
        tN++;
    }

    function move(nx, ny, nz, ne, offset) {
        const de = ne - e;
        const moved = nx !== x || ny !== y || nz !== z;
        if (moved) {
            if (de > 1e-6) {
                addExtrusion(x, y, z, nx, ny, nz, de, offset);
                filamentUsed += de;
            } else {
                addTravel(x, y, z, nx, ny, nz);
            }
        }
        x = nx; y = ny; z = nz; e = ne;
    }

    function arc(cw, p, offset) {
        const nx = p.X !== undefined ? (absXYZ ? p.X : x + p.X) : x;
        const ny = p.Y !== undefined ? (absXYZ ? p.Y : y + p.Y) : y;
        const nz = p.Z !== undefined ? (absXYZ ? p.Z : z + p.Z) : z;
        const ne = p.E !== undefined ? (absE ? p.E : e + p.E) : e;
        let cx, cy;
        if (p.I !== undefined || p.J !== undefined) {
            cx = x + (p.I || 0);
            cy = y + (p.J || 0);
        } else if (p.R !== undefined) {
            // Radius form: centre on the perpendicular bisector.
            const r = p.R;
            const mx = (x + nx) / 2, my = (y + ny) / 2;
            const dx = nx - x, dy = ny - y;
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d < 1e-6 || Math.abs(r) < d / 2) {
                move(nx, ny, nz, ne, offset);
                return;
            }
            const hh = Math.sqrt(r * r - (d / 2) * (d / 2));
            const sign = (cw ? 1 : -1) * (r > 0 ? 1 : -1);
            cx = mx + (sign * hh * dy) / d;
            cy = my - (sign * hh * dx) / d;
        } else {
            move(nx, ny, nz, ne, offset);
            return;
        }
        const r = Math.hypot(x - cx, y - cy);
        const a0 = Math.atan2(y - cy, x - cx);
        const a1 = Math.atan2(ny - cy, nx - cx);
        let sweep = a1 - a0;
        if (cw) {
            if (sweep >= -1e-9) sweep -= 2 * Math.PI;
        } else if (sweep <= 1e-9) {
            sweep += 2 * Math.PI;
        }
        const steps = Math.max(1, Math.min(360, Math.ceil((Math.abs(sweep) * r) / 0.5)));
        const sz = z, se = e;
        for (let i = 1; i <= steps; i++) {
            const t = i / steps;
            if (i === steps) {
                move(nx, ny, nz, ne, offset);
            } else {
                const a = a0 + sweep * t;
                move(cx + r * Math.cos(a), cy + r * Math.sin(a), sz + (nz - sz) * t, se + (ne - se) * t, offset);
            }
        }
    }

    function params(code) {
        const p = {};
        const parts = code.split(/\s+/);
        for (let i = 1; i < parts.length; i++) {
            const s = parts[i];
            if (!s) continue;
            const k = s.charCodeAt(0) & ~32; // upper-case letter
            const v = parseFloat(s.substring(1));
            if (!isNaN(v)) p[String.fromCharCode(k)] = v;
        }
        return p;
    }

    function handleLine(line, offset) {
        lineNo++;
        let semi = line.indexOf(";");
        if (semi >= 0) {
            const c = line.substring(semi + 1).trim();
            if (c.startsWith("TYPE:")) type = typeFromName(c.substring(5));
            else if (c.startsWith("FEATURE:")) type = typeFromName(c.substring(8));
            else if (c.startsWith("WIDTH:")) commentWidth = parseFloat(c.substring(6)) || 0;
            else if (c.startsWith("LINE_WIDTH:")) commentWidth = parseFloat(c.substring(11)) || 0;
            else if (c.startsWith("HEIGHT:")) markerHeight(parseFloat(c.substring(7)) || 0);
            else if (c.startsWith("LAYER_HEIGHT:")) markerHeight(parseFloat(c.substring(13)) || 0);
            else if (c === "LAYER_CHANGE" || c === "CHANGE_LAYER" || /^LAYER:-?\d+$/.test(c)) markerLayer();
            else if (c.startsWith("Z:")) markerZ(parseFloat(c.substring(2)));
            else if (c.startsWith("Z_HEIGHT:")) markerZ(parseFloat(c.substring(9)));
            line = line.substring(0, semi);
        }
        line = line.trim();
        if (!line) return;
        const c0 = line.charCodeAt(0);
        if (c0 === 78 || c0 === 110) {
            // Line number "N123 G1 ..." -> drop it.
            const sp = line.indexOf(" ");
            if (sp < 0) return;
            line = line.substring(sp + 1).trim();
        }
        const sp = line.indexOf(" ");
        const cmd = (sp < 0 ? line : line.substring(0, sp)).toUpperCase();
        switch (cmd) {
            case "G0":
            case "G00":
            case "G1":
            case "G01": {
                const p = params(line);
                const nx = p.X !== undefined ? (absXYZ ? p.X : x + p.X) : x;
                const ny = p.Y !== undefined ? (absXYZ ? p.Y : y + p.Y) : y;
                const nz = p.Z !== undefined ? (absXYZ ? p.Z : z + p.Z) : z;
                const ne = p.E !== undefined ? (absE ? p.E : e + p.E) : e;
                move(nx, ny, nz, ne, offset);
                break;
            }
            case "G2":
            case "G02":
                arc(true, params(line), offset);
                break;
            case "G3":
            case "G03":
                arc(false, params(line), offset);
                break;
            case "G28": {
                const p = params(line);
                const all = p.X === undefined && p.Y === undefined && p.Z === undefined;
                if (all || p.X !== undefined) x = 0;
                if (all || p.Y !== undefined) y = 0;
                if (all || p.Z !== undefined) z = 0;
                break;
            }
            case "G90":
                absXYZ = true;
                absE = !eModeRel;
                break;
            case "G91":
                absXYZ = false;
                absE = false;
                break;
            case "M82":
                eModeRel = false;
                absE = absXYZ;
                break;
            case "M83":
                eModeRel = true;
                absE = false;
                break;
            case "G92": {
                const p = params(line);
                if (p.X !== undefined) x = p.X;
                if (p.Y !== undefined) y = p.Y;
                if (p.Z !== undefined) z = p.Z;
                if (p.E !== undefined) e = p.E;
                break;
            }
        }
    }

    const res = await fetch(url, {credentials: "same-origin"});
    if (!res.ok) throw new Error("Download failed: HTTP " + res.status);
    const total = Number(res.headers.get("Content-Length")) || size || 0;

    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let rest = "";
    let restOffset = 0; // file offset of the start of `rest` (approximate: chars ~ bytes for G-code)
    let received = 0;
    let lastReport = 0;

    for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        received += value.byteLength;
        const text = rest + decoder.decode(value, {stream: true});
        let start = 0;
        let nl;
        while ((nl = text.indexOf("\n", start)) >= 0) {
            const endOffset = restOffset + nl + 1;
            handleLine(text.substring(start, nl), endOffset);
            start = nl + 1;
        }
        restOffset += start;
        rest = text.substring(start);

        if (total) {
            const pct = (received * 100) / total;
            if (pct - lastReport >= 2) {
                lastReport = pct;
                self.postMessage({type: "progress", pct});
            }
        }
    }
    rest += decoder.decode();
    if (rest) handleLine(rest, restOffset + rest.length);

    // Per-layer end indices (exclusive). Layers are in file order, so these are monotonic.
    const L = layerZ.length;
    const extEnd = new Uint32Array(L);
    const travEnd = new Uint32Array(L);
    {
        let j = 0;
        for (let l = 0; l < L; l++) {
            while (j < eN && eLayer[j] <= l) j++;
            extEnd[l] = j;
        }
        j = 0;
        for (let l = 0; l < L; l++) {
            while (j < tN && tLayer[j] <= l) j++;
            travEnd[l] = j;
        }
    }

    const out = {
        type: "done",
        ext: {
            pos: ePos.slice(0, eN * 6),
            type: eType.slice(0, eN),
            width: eWidth.slice(0, eN),
            offset: eOffset.slice(0, eN),
            count: eN
        },
        travel: {pos: tPos.slice(0, tN * 6), count: tN},
        layers: {
            z: Float32Array.from(layerZ),
            height: Float32Array.from(layerH),
            extEnd,
            travEnd
        },
        bounds: eN ? {minX, minY, minZ, maxX, maxY, maxZ} : null,
        stats: {lines: lineNo, filament: filamentUsed}
    };
    self.postMessage(out, [
        out.ext.pos.buffer,
        out.ext.type.buffer,
        out.ext.width.buffer,
        out.ext.offset.buffer,
        out.travel.pos.buffer,
        out.layers.z.buffer,
        out.layers.height.buffer,
        extEnd.buffer,
        travEnd.buffer
    ]);
}
