/**
 * Saldos por cuenta y por fondo.
 * - Cuentas de Débito/Efectivo/Ahorro/Otro guardan dinero disponible.
 * - Cuentas de Crédito guardan deuda (un gasto la sube, un pago la baja).
 * - Cada peso de una cuenta pertenece a un fondo ("Mío" por defecto).
 * - El saldo inicial de una cuenta es del fondo Mío y ya incluye todo lo anterior a su fecha inicial.
 */
export const MIO = 'mio';
export const fondoDe = x => x?.fondo_id || MIO;
export const esMio = x => fondoDe(x) === MIO;
export const esCredito = c => c?.tipo === 'Crédito';

/** Valor actual estimado de una inversión: última valuación + flujos posteriores */
export function valorInversion(inv, invMovs, vals) {
  const vs = vals.filter(v => v.inversion_id === inv.id).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const u = vs[vs.length - 1];
  const flujos = invMovs.filter(m => m.inversion_id === inv.id && (!u || m.fecha > u.fecha))
    .reduce((s, m) => s + (m.tipo === 'retiro' ? -m.monto : m.monto), 0);
  return (u ? u.valor_mxn : 0) + flujos;
}

export function cartera({ cuentas, fondos, movs, transferencias, inversiones, invMovs, vals }) {
  const porId = new Map(cuentas.map(c => [c.id, c]));
  const saldo = new Map(); // `${cuenta}|${fondo}` -> dinero (débito) o deuda (crédito)
  const sumar = (cid, fid, v) => { const k = `${cid}|${fid || MIO}`; saldo.set(k, (saldo.get(k) || 0) + v); };
  // x > 0: entra dinero a la cuenta; x < 0: sale dinero
  const mover = (cid, fid, x, fecha) => {
    const c = porId.get(cid);
    if (!c || fecha < (c.fecha_inicial || '')) return;
    sumar(cid, fid, esCredito(c) ? -x : x);
  };

  cuentas.forEach(c => sumar(c.id, MIO, Number(c.saldo_inicial) || 0));
  movs.forEach(m => m.cuenta_id && mover(m.cuenta_id, fondoDe(m), m.tipo === 'ingreso' ? m.monto : -m.monto, m.fecha));
  transferencias.forEach(t => {
    mover(t.de_cuenta, t.de_fondo, -t.monto, t.fecha);
    mover(t.a_cuenta, t.a_fondo, t.monto, t.fecha);
  });
  invMovs.forEach(m => {
    if (!m.cuenta_id) return;
    const inv = inversiones.find(i => i.id === m.inversion_id);
    mover(m.cuenta_id, fondoDe(inv), m.tipo === 'retiro' ? m.monto : -m.monto, m.fecha);
  });

  const neto = (c, v) => (esCredito(c) ? -v : v); // contribución al patrimonio
  const fondosInfo = fondos.map(f => {
    const porCuenta = cuentas.map(c => ({ cuenta: c, monto: saldo.get(`${c.id}|${f.id}`) || 0 }))
      .filter(x => Math.abs(x.monto) > 0.005);
    const liquido = porCuenta.filter(x => !esCredito(x.cuenta)).reduce((s, x) => s + x.monto, 0);
    const deuda = porCuenta.filter(x => esCredito(x.cuenta)).reduce((s, x) => s + x.monto, 0);
    const invs = inversiones.filter(i => i.activo && fondoDe(i) === f.id)
      .map(i => ({ inv: i, valor: valorInversion(i, invMovs, vals) }));
    const invertido = invs.reduce((s, x) => s + x.valor, 0);
    return { fondo: f, porCuenta, liquido, deuda, invs, invertido, total: liquido - deuda + invertido };
  });
  const cuentasInfo = cuentas.map(c => {
    const porFondo = fondos.map(f => ({ fondo: f, monto: saldo.get(`${c.id}|${f.id}`) || 0 }))
      .filter(x => Math.abs(x.monto) > 0.005);
    return { cuenta: c, porFondo, total: porFondo.reduce((s, x) => s + x.monto, 0), neto: neto(c, porFondo.reduce((s, x) => s + x.monto, 0)) };
  });
  return { fondos: fondosInfo, cuentas: cuentasInfo };
}
