const { contextBridge, ipcRenderer: r } = require('electron');
contextBridge.exposeInMainWorld('equipo', {
  carpeta: () => r.invoke('carpeta'), elegirCarpeta: () => r.invoke('elegir'), guardar: (p, b) => r.invoke('guardar', p, b), existe: p => r.invoke('existe', p),
  abrirCarpeta: p => r.invoke('abrir', p), secreto: v => r.invoke('secreto', v), recordar: a => r.invoke('recordar', a), buscarParche: () => r.invoke('buscarParche'), aplicarParche: () => r.invoke('aplicarParche'), abrioBien: () => r.invoke('abrioBien'), probarAviso: () => r.invoke('probar'),
});
