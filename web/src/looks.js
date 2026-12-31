// Material corrections per vehicle. Names come from the original model files.
const paint = (color, extra) => ({ color, metalness: 0, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.03, ...extra });
const metallic = (color, extra) => ({ color, metalness: 0.88, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03, ...extra });
const glass = (opacity = 0.42, color = '#06090a') => ({ color, metalness: 0, roughness: 0.02, transparent: true, opacity, clearcoat: 0, ior: 1.55, map: null, roughnessMap: null, metalnessMap: null });
const lens = (extra) => ({ metalness: 0, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, transparent: false, opacity: 1, ...extra });

export const LOOKS = {
  civic: {
    Body_MAT: { metalness: 0, roughness: 0.45, clearcoat: 1, clearcoatRoughness: 0.03, color: '#e9ebec' },
    Glass_MAT: glass(0.3), Glass_02_MAT: { ...glass(0.6, '#5a1006') }, Silver_MAT: { metalness: 0.95, roughness: 0.28, color: '#b9bcc0' },
  },
  nissan: { GLASS: { roughness: 0.04, metalness: 0, metalnessMap: null, roughnessMap: null, opacity: 0.72 } },
  lct: {
    bodycolor: paint('#e8e8e4'), UCB_GLASS_CLEAN: glass(0.35), UCB_BOTTOM: { metalness: 0, metalnessMap: null, roughness: 0.55, roughnessMap: null },
    krmlgtbdy85_headlights: lens(), wheel_truck_stamp: { metalness: 0.4, roughness: 0.45 }, GEN4DR_INTERIOR: { metalness: 0, roughness: 0.8 }, tier_1o: { metalness: 0 },
  },
  van: {
    Body: metallic('#2f6ba6', { metalness: 0.7 }), UCB_GLASS_CLEAN: glass(0.55), UCB_BOTTOM: { metalness: 0, metalnessMap: null, roughness: 0.6, roughnessMap: null }, SHVAN95_HEADLIGHTS: lens(),
  },
  vespa: {
    material: paint('#9cc4b7', { map: null, normalMap: null, roughnessMap: null, metalnessMap: null, flip: true }), chrome: { roughness: 0.08, color: '#e6e6e6' }, Material_57: { roughness: 0.6 }, Material_72: { roughness: 0.2 }, Material_84: { flip: true },
  },
  bike: {
    Paint: paint('#b30c08'), Glass: glass(0.35), Red_Plastic_Shiny: lens({ color: '#8c0503' }), Chrome: { roughness: 0.08 }, Black_Paint: { clearcoat: 1, clearcoatRoughness: 0.05 },
    Milky_Plastic: { transparent: false, opacity: 1, color: '#c9ccd0', roughness: 0.2 }, Brake_Fluid: { transparent: false, opacity: 1 },
  },
  defender: {
    'Material.005': paint('#44543f', { roughness: 0.5 }), glass: glass(0.35), 'Material.006': glass(0.35), black_chrome: { color: '#0c0c0c', metalness: 0, roughness: 0.45 },
    matteblack: { color: '#101010', roughness: 0.8 }, Material: { color: '#141414', roughness: 0.75 }, rubber: { roughness: 0.9 }, blackplastic: { color: '#0d0d0d', roughness: 0.6 },
    'Material.002': { color: '#0a0a0a' }, chrome: { color: '#8b8b8b', roughness: 0.25 }, 'Material.007': { roughness: 0.35, color: '#c9ccce' }, 'Material.009': lens({ color: '#cfd4d6', roughness: 0.15 }), 'Material.014': lens({ color: '#cfd4d6' }),
    'Material.008': { roughness: 0.05 }, 'Material.003': lens({ color: '#c46a05' }), redplastic: lens({ color: '#8f0b06' }),
  },
  volvo: {
    Car_Paint: metallic('#bfc6ce'), Glass: glass(0.62), Glass_headlights: glass(0.18), Glass_wavey: glass(0.2), Glass_Taillight: glass(0.35, '#4a0503'), Translucent_Glass: lens({ color: '#8a0d08' }), 'Translucent_Glass.001': lens({ color: '#7c0a06' }),
    GlassRunninglight: lens({ color: '#dfe3e4' }), turnsignal: lens({ color: '#a34a05' }), Turn_signaltaillight: lens({ color: '#8a0d08' }), rubber: { roughness: 0.7 }, 'Tire.001': { roughness: 0.92 },
  },
};
