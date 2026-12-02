// Original owner photos supplied in gambar-edit. See docs/design/jo-venta/asset-manifest.json.
// The old approved flattened hero is retained as an explicit image-failure fallback.
import { ownerPhotography } from "./wedding-media.generated";

export const weddingMedia = {
  hero: ownerPhotography.cover,
  heroFallback: "/assets/hero/opened-hero.png",
  bride: ownerPhotography.venta,
  groom: ownerPhotography.jo,
  quoteBackdrop: ownerPhotography.pic01,
  gallery: [
    {
      src: ownerPhotography.pic01,
      fullSrc: ownerPhotography.pic01,
      width: 1200,
      height: 1800,
    },
    {
      src: ownerPhotography.pic02,
      fullSrc: ownerPhotography.pic02,
      width: 1400,
      height: 934,
    },
    {
      src: ownerPhotography.pic03,
      fullSrc: ownerPhotography.pic03,
      width: 1200,
      height: 1800,
    },
    {
      src: ownerPhotography.pic04,
      fullSrc: ownerPhotography.pic04,
      width: 1400,
      height: 933,
    },
    {
      src: ownerPhotography.pic05,
      fullSrc: ownerPhotography.pic05,
      width: 1400,
      height: 933,
    },
    {
      src: ownerPhotography.pic06,
      fullSrc: ownerPhotography.pic06,
      width: 1280,
      height: 1920,
    },
  ],
} as const;
