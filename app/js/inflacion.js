// Inflación anual de Colombia, de diciembre a diciembre (DANE), y pronósticos publicados.
export const CORTE = 'diciembre de 2026';
export const HISTORIA = { 2010: 3.17, 2011: 3.73, 2012: 2.44, 2013: 1.94, 2014: 3.66, 2015: 6.77, 2016: 5.75, 2017: 4.09, 2018: 3.18, 2019: 3.80, 2020: 1.61, 2021: 5.62, 2022: 13.12, 2023: 9.28, 2024: 5.20, 2025: 5.10 };
export const ULTIMA = { mes: 'noviembre de 2026', valor: 6.62 };
// Equipo técnico del Banco de la República, Informe de Política Monetaria de octubre de 2026: llega a la meta de 3 % durante 2028.
export const BANREP = { anios: { 2026: 7.1, 2027: 4.8 }, largoPlazo: 3 };
export const promedio = (desde, hasta) => { let p = 1; for (let a = desde; a <= hasta; a++) p *= 1 + HISTORIA[a] / 100; return (Math.pow(p, 1 / (hasta - desde + 1)) - 1) * 100; };
export const DECADA = Math.round(promedio(2016, 2025) * 100) / 100;
export const escenarios = analistas => [
  { id: 'banrep', n: 'Banco de la República', c: 'BanRep', d: 'Baja a 3 % en 2028', inf: BANREP },
  { id: 'esperada', n: 'Analistas', c: 'Analistas', d: 'La que usa el resto de la app', inf: analistas },
  { id: 'decada', n: 'Como la última década', c: 'Década', d: 'Promedio de 2016 a 2025', inf: { anios: {}, largoPlazo: DECADA } },
  { id: '7', n: 'Alta', c: 'Alta', d: '7 % todos los años', inf: { anios: {}, largoPlazo: 7 } },
];
