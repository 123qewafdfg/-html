// 解密Worker脚本

// 吉尔伯特曲线算法
function gilbert2d(width, height) {
    const coords = [];
    if (width >= height) {
        generate(0, 0, width, 0, 0, height, coords, width);
    } else {
        generate(0, 0, 0, height, width, 0, coords, width);
    }
    return coords;
}

function generate(x, y, ax, ay, bx, by, coords, imgWidth) {
    const w = Math.abs(ax + ay);
    const h = Math.abs(bx + by);
    const dax = Math.sign(ax) || 0, day = Math.sign(ay) || 0;
    const dbx = Math.sign(bx) || 0, dby = Math.sign(by) || 0;
    if (h === 1) {
        for (let i = 0; i < w; i++) {
            coords.push(y * imgWidth + x);
            x += dax; y += day;
        }
        return;
    }
    if (w === 1) {
        for (let i = 0; i < h; i++) {
            coords.push(y * imgWidth + x);
            x += dbx; y += dby;
        }
        return;
    }
    let ax2 = Math.floor(ax / 2), ay2 = Math.floor(ay / 2);
    let bx2 = Math.floor(bx / 2), by2 = Math.floor(by / 2);
    if (2 * w > 3 * h) {
        if ((Math.abs(ax2 + ay2) % 2) !== 0 && w > 2) { ax2 += dax; ay2 += day; }
        generate(x, y, ax2, ay2, bx, by, coords, imgWidth);
        generate(x + ax2, y + ay2, ax - ax2, ay - ay2, bx, by, coords, imgWidth);
    } else {
        if ((Math.abs(bx2 + by2) % 2) !== 0 && h > 2) { bx2 += dbx; by2 += dby; }
        generate(x, y, bx2, by2, ax2, ay2, coords, imgWidth);
        generate(x + bx2, y + by2, ax, ay, bx - bx2, by - by2, coords, imgWidth);
        generate(x + (ax - dax) + (bx2 - dbx), y + (ay - day) + (by2 - dby),
               -bx2, -by2, -(ax - ax2), -(ay - ay2), coords, imgWidth);
    }
}

function getGilbertIndices(w, h) { return new Uint32Array(gilbert2d(w, h)); }

function getGilbertOffset(key, totalPixels) {
    if (!key) return Math.round((Math.sqrt(5) - 1) / 2 * totalPixels);
    else { let hash = 0; for (let i = 0; i < key.length; i++) hash = ((hash << 5) - hash) + key.charCodeAt(i); hash = Math.abs(hash); return hash % totalPixels; }
}

// 块打乱相关函数
function simpleHash(str) { let h = 0; if (!str) return 123456; for (let i = 0; i < str.length; i++) { h = ((h << 5) - h) + str.charCodeAt(i); h |= 0; } return Math.abs(h); }

function createSeededRNG(seed) { return function() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; } }

function generateBlockOrder(numBlocks, key) {
    const seed = simpleHash(key);
    const rng = createSeededRNG(seed);
    const order = Array.from({length: numBlocks}, (_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    return order;
}

// 生成吉尔伯特映射
function buildGilbertDecryptMap(width, height, offset) {
    const total = width * height;
    const curve = getGilbertIndices(width, height);
    const rolled = new Uint32Array(total);
    for (let i = 0; i < total; i++) {
        const idx = (i + offset) % total;
        rolled[i] = curve[idx < 0 ? idx + total : idx];
    }
    const encMap = new Uint32Array(total);
    for (let i = 0; i < total; i++) {
        encMap[curve[i]] = rolled[i];
    }
    const map = new Uint32Array(total);
    for (let i = 0; i < total; i++) {
        map[encMap[i]] = i;
    }
    return map;
}

// 生成块打乱映射
function buildBlockDecryptMap(width, height, blockW, blockH, key) {
    const cols = Math.ceil(width / blockW);
    const rows = Math.ceil(height / blockH);
    const totalBlocks = cols * rows;
    const encryptOrder = generateBlockOrder(totalBlocks, key);
    const blocks = [];
    
    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
            const x = col * blockW, y = row * blockH;
            const w = Math.min(blockW, width - x), h = Math.min(blockH, height - y);
            blocks.push({x, y, w, h, col, row, idx: row * cols + col});
        }
    }
    
    const decryptMap = new Uint32Array(width * height);
    
    for (let srcBlockIdx = 0; srcBlockIdx < totalBlocks; srcBlockIdx++) {
        const dstBlockIdx = encryptOrder[srcBlockIdx];
        const srcBlock = blocks[srcBlockIdx];
        const dstBlock = blocks[dstBlockIdx];
        const srcBlockWidth = srcBlock.w;
        const srcBlockHeight = srcBlock.h;
        const srcXStart = srcBlock.x;
        const srcYStart = srcBlock.y;
        const dstXStart = dstBlock.x;
        const dstYStart = dstBlock.y;
        
        for (let i = 0; i < srcBlockWidth * srcBlockHeight; i++) {
            const localX = i % srcBlockWidth;
            const localY = Math.floor(i / srcBlockWidth);
            const srcX = srcXStart + localX;
            const srcY = srcYStart + localY;
            const dstX = dstXStart + localX;
            const dstY = dstYStart + localY;
            
            if (dstX < width && dstY < height) {
                const srcIdx = srcY * width + srcX;
                const dstIdx = dstY * width + dstX;
                decryptMap[srcIdx] = dstIdx;
            }
        }
    }
    
    return decryptMap;
}

// 生成原始解密映射
function generateRawDecryptMap(decMode, videoWidth, videoHeight, blockW, blockH, secretKey) {
    if (!videoWidth || !videoHeight) throw new Error('视频尺寸未就绪');
    if (decMode === 'gilbert') {
        const totalPixels = videoWidth * videoHeight;
        const offset = getGilbertOffset(secretKey, totalPixels);
        return buildGilbertDecryptMap(videoWidth, videoHeight, offset);
    } else {
        return buildBlockDecryptMap(videoWidth, videoHeight, blockW, blockH, secretKey);
    }
}

// 处理消息
self.addEventListener('message', function(e) {
    const { action, data } = e.data;
    
    try {
        switch (action) {
            case 'generateMap':
                const { decMode, width, height, blockW, blockH, key } = data;
                const map = generateRawDecryptMap(decMode, width, height, blockW, blockH, key);
                // 将Uint32Array转换为普通数组以便传输
                const mapArray = Array.from(map);
                self.postMessage({ action: 'mapGenerated', data: { map: mapArray, width, height } });
                break;
            default:
                self.postMessage({ action: 'error', data: { message: '未知操作' } });
        }
    } catch (error) {
        self.postMessage({ action: 'error', data: { message: error.message } });
    }
});
