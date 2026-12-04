/** Starting values of the Auto-Playlist Wizard. */
export const DEFAULT_WIZARD = {
  title: 'Cartridge: Curated Flow',
  description: 'Auto-generated with Cartridge smart flow curator',
  genre: 'all',
  decade: 'all',
  bpm: 'all',
  energy: 'all',
  mood: 'all',
  flowOrder: 'bpm_ramp' as 'bpm_ramp' | 'energy_ramp' | 'newest' | 'popularity' | 'shuffle',
  limit: 50,
}
