import { state } from '../core/state.js';

export const SHIP_ATLAS_URL = './assets/images/ship-atlas.png';
export const PILOT_SPRITE_URL = './assets/images/pilot-rill.png';
export const RIVAL_ATLAS_URLS = [
  './assets/images/rival-atlas-0.jpg',
  './assets/images/rival-atlas-1.jpg',
  './assets/images/rival-atlas-2.jpg',
];

function loadAtlasImage(url, onReady) {
  const img = new Image();
  img.onload = () => {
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
  const pilotImg = new Image();
  pilotImg.onload = () => {
    if (state.pilotView) state.pilotView.dirty = true;
  };
  pilotImg.src = PILOT_SPRITE_URL;
  state.pilotSprite = pilotImg;
}
