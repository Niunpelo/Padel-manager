/* Datos del club: escudos, equipaciones, personal y economía. Todos los nombres son inventados. */
window.PM_DATA = {
  CRESTS: [
    { id: 'tinta', a: '#121417', b: '#C6F432', shape: 'escudo' },
    { id: 'azul', a: '#1E55C6', b: '#FFFFFF', shape: 'circulo' },
    { id: 'verde', a: '#14A06F', b: '#FFFFFF', shape: 'escudo' },
    { id: 'coral', a: '#E4572E', b: '#FFFFFF', shape: 'rombo' },
    { id: 'claro', a: '#F3F3EF', b: '#121417', shape: 'circulo' }
  ],
  // equipaciones de los rivales (camiseta, detalle, pantalón)
  KITS: [
    ['#f4f4f2', '#d8262f', '#1b1b1f'], ['#1b1b1f', '#f08a2c', '#1b1b1f'], ['#d8262f', '#ffffff', '#1b1b1f'],
    ['#0f7a55', '#ffffff', '#0d1a38'], ['#f0c419', '#14306e', '#14306e'], ['#5aa9e6', '#ffffff', '#0d1a38'],
    ['#8a5cc7', '#e4ef3a', '#1b1b1f'], ['#ffffff', '#14306e', '#14306e']
  ],
  STAFF: {
    trainer: {
      name: 'Entrenador personal', unlock: 'trainer', wage: 220, sign: 1500,
      blurb: 'Entrena un 30% mejor y se lesiona un 35% menos.',
      names: ['Hugo Rebollo', 'Marina Echave', 'Gerardo Sanz', 'Amparo Vidal', 'Bruno Calatrava', 'Elisa Montaner']
    },
    nutri: {
      name: 'Nutricionista', unlock: 'nutri', wage: 180, sign: 1200,
      blurb: 'Se cansa un 22% menos en los partidos, recupera más rápido y se lesiona un 25% menos.',
      names: ['Nerea Olazábal', 'Teresa Bolaños', 'Ricardo Pons', 'Irene Vallejo', 'Jaime Cantero', 'Lucía Prieto']
    }
  },
  SQUAD_MAX: 6,
  SQUAD_MIN: 2,
  START_MONEY: 9000,
  SEASON_WEEKS: 20,
  sponsor: (tier, points) => 650 + tier * 700 + Math.round(points * 0.35 / 10) * 10
};
