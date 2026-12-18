import { House, Utensils, Trash2, Bath, WashingMachine, PawPrint, Flower2, UtensilsCrossed, ShoppingBasket, Sparkles } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export const RESP_ICONS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: 'piatti', label: 'Piatti', icon: Utensils },
  { id: 'tavola', label: 'Tavola', icon: UtensilsCrossed },
  { id: 'spazzatura', label: 'Spazzatura', icon: Trash2 },
  { id: 'bagno', label: 'Bagno', icon: Bath },
  { id: 'bucato', label: 'Bucato', icon: WashingMachine },
  { id: 'animali', label: 'Animali', icon: PawPrint },
  { id: 'piante', label: 'Piante', icon: Flower2 },
  { id: 'spesa', label: 'Spesa', icon: ShoppingBasket },
  { id: 'pulizie', label: 'Pulizie', icon: Sparkles },
  { id: 'casa', label: 'Casa', icon: House },
]

export function RespIcon({ id, size = 22 }: { id: string; size?: number }) {
  const Icon = RESP_ICONS.find((i) => i.id === id)?.icon ?? House
  return <Icon size={size} aria-hidden />
}
