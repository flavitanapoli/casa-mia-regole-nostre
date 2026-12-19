import { House, Utensils, Trash2, Bath, WashingMachine, PawPrint, Flower2, UtensilsCrossed, ShoppingBasket, Sparkles } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { tr } from '../../lib/i18n'

export const RESP_ICONS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: 'piatti', label: tr('Piatti'), icon: Utensils },
  { id: 'tavola', label: tr('Tavola'), icon: UtensilsCrossed },
  { id: 'spazzatura', label: tr('Spazzatura'), icon: Trash2 },
  { id: 'bagno', label: tr('Bagno'), icon: Bath },
  { id: 'bucato', label: tr('Bucato'), icon: WashingMachine },
  { id: 'animali', label: tr('Animali'), icon: PawPrint },
  { id: 'piante', label: tr('Piante'), icon: Flower2 },
  { id: 'spesa', label: tr('Spesa'), icon: ShoppingBasket },
  { id: 'pulizie', label: tr('Pulizie'), icon: Sparkles },
  { id: 'casa', label: tr('Casa'), icon: House },
]

export function RespIcon({ id, size = 22 }: { id: string; size?: number }) {
  const Icon = RESP_ICONS.find((i) => i.id === id)?.icon ?? House
  return <Icon size={size} aria-hidden />
}
