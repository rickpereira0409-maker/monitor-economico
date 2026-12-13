// Mercado paralelo (câmbio informal): só os países em que existe cotação pública divulgada e que interessam à empresa.
// São referências de agregadores (não oficiais) e nunca devem ser usadas para fechar operação: a empresa opera por banco/corretora autorizada.
export const PARALLEL = [
  {
    code: 'AR', name: 'Argentina', currency: 'ARS', unit: 'pesos por US$ 1',
    api: 'https://dolarapi.com/v1/dolares', sourceName: 'DolarAPI (dolarapi.com)', sourceUrl: 'https://dolarapi.com',
    oficial: { casa: 'oficial', label: 'Dólar oficial' },
    paralelo: { casa: 'blue', label: 'Dólar blue (câmbio informal)' },
  },
  {
    code: 'BO', name: 'Bolívia', currency: 'BOB', unit: 'bolivianos por US$ 1',
    api: 'https://bo.dolarapi.com/v1/dolares', sourceName: 'DolarAPI Bolívia (bo.dolarapi.com)', sourceUrl: 'https://bo.dolarapi.com',
    oficial: { casa: 'oficial', label: 'Dólar oficial' },
    paralelo: { casa: 'binance', label: 'Binance P2P (referência do paralelo)' },
  },
];
export const parallelByCode = Object.fromEntries(PARALLEL.map((c) => [c.code, c]));
export const ARGENTINA_FALLBACK = { latest: 'https://api.bluelytics.com.ar/v2/latest', evolution: 'https://api.bluelytics.com.ar/v2/evolution.json', sourceName: 'Bluelytics (bluelytics.com.ar)' };
