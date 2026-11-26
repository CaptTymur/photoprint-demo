// Demo configuration. All prices and formats are PLACEHOLDERS until confirmed by the workshop.
export const CONFIG = {
  shop: {
    name: 'Kodak Express',
    address: { ka: 'ვაჟა-ფშაველას გამზ. 79ა, თბილისი', en: '79A Vazha-Pshavela Ave, Tbilisi', ru: 'пр. Важа-Пшавела 79А, Тбилиси' },
  },
  currency: '₾',
  // Shared storage (Firebase Realtime Database, REST). null = single-device mode (browser storage only).
  dbUrl: 'https://photoprint-demo-4b7318-default-rtdb.europe-west1.firebasedatabase.app',
  pricesAreDemo: true,
  formats: [
    { id: '9x13', w: 9, h: 13, price: 0.5 },
    { id: '10x15', w: 10, h: 15, price: 0.6, popular: true },
    { id: '13x18', w: 13, h: 18, price: 1.0 },
    { id: '15x21', w: 15, h: 21, price: 1.2 },
    { id: '20x30', w: 20, h: 30, price: 4.0 },
    { id: '30x40', w: 30, h: 40, price: 8.0 },
  ],
  papers: ['glossy', 'matte'],
  maxPhotos: 20,
  photoMaxSide: 1800, // demo keeps a reduced copy; the production version stores originals
  thumbSide: 260,
};
