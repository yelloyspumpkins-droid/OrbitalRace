import { state } from '../core/state.js';

export const SHIP_ATLAS_URL = './assets/images/ship-atlas.png';
export const RIVAL_ATLAS_URLS = [
  './assets/images/rival-atlas-0.jpg',
  './assets/images/rival-atlas-1.jpg',
  './assets/images/rival-atlas-2.jpg',
];

export const MODEL_TEXTURE_URLS = [
  './assets/images/pilot-red.jpg',
  './assets/images/pilot-black.jpg',
  './assets/images/rival-blue.jpg',
  './assets/images/rival-green.jpg',
  './assets/images/rival-multi.jpg',
  './assets/images/ring-segment.jpg',
  './assets/images/sportik-beta1.jpg',
  './assets/images/sportik-dark.jpg',
  './assets/images/alpha2-starlance.jpg',
  './assets/images/alpha3-shadow.jpg',
  './assets/images/debris-neon.jpg',
  './assets/images/debris-orbital.jpg',
  './assets/images/debris-shardforge.jpg',
];

function loadAtlasImage(url, onReady) {
  const img = new Image();
  img.onload = () => {
    if (!onReady) return;
    const surface = document.createElement('canvas');
    surface.width = surface.height = 2048;
    const g = surface.getContext('2d');
    g.drawImage(img, 0, 0);
    onReady(g.getImageData(0, 0, 2048, 2048).data);
  };
  img.src = url;
  return img;
}

export function initShipAtlas() {
  state.atlasImage = loadAtlasImage(SHIP_ATLAS_URL, (pixels) => {
    state.atlasPixels = pixels;
  });
  RIVAL_ATLAS_URLS.forEach((url, index) => {
    state.rivalAtlasImages[index] = loadAtlasImage(url, (pixels) => {
      state.rivalAtlasPixels[index] = pixels;
    });
  });
  MODEL_TEXTURE_URLS.forEach((url, index) => {
    state.modelTexImages[index] = loadAtlasImage(url, null);
  });
}
