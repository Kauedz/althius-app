import { SIGNAL_FAMILIES, SIGNAL_NICHES, SIGNAL_TYPES } from './data'
import type { SignalFamily, SignalNiche, SignalType } from './types'

export type { SignalFamily, SignalNiche, SignalType }
export { SIGNAL_FAMILIES, SIGNAL_NICHES, SIGNAL_TYPES }

export function signalTypesByFamily(familyId: string): SignalType[] {
  return SIGNAL_TYPES.filter((type) => type.familyId === familyId)
}

export function signalTypesByNiche(nicheId: string): SignalType[] {
  return SIGNAL_TYPES.filter((type) => type.nicheIds.includes(nicheId))
}

export function findSignalType(id: string): SignalType | undefined {
  return SIGNAL_TYPES.find((type) => type.id === id)
}
