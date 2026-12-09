import { state } from '../core/state.js';

export const SHIP_ATLAS_URL = './assets/images/ship-atlas.png';

export function initShipAtlas() {
  const img = new Image();
  img.onload = () => {
    const surface = document.createElement('canvas');
    surface.width = surface.height = 2048;
    const g = surface.getContext('2d');
    g.drawImage(img, 0, 0);
    state.atlasPixels = g.getImageData(0, 0, 2048, 2048).data;
  };
  img.src = SHIP_ATLAS_URL;
  state.atlasImage = img;
}
