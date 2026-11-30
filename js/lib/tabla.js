import { api } from '../api.js';

/** CRUD genérico para las tablas simples del Apps Script */
export const listar = tabla => api('tabla.list', { tabla });
export const guardar = (tabla, id, datos, fotos = [], quitarFotos = []) =>
  api('tabla.save', { tabla, id, datos, fotos: fotos.map(f => ({ data: f.data, mime: f.mime })), quitarFotos });
export const borrar = (tabla, id) => api('tabla.delete', { tabla, id });
export const idsFotos = r => String(r?.foto_id || '').split(',').filter(Boolean);
