import { createContext } from 'react'

export type AuthProfileSummary = {
  fullName: string
  email: string
  role: string
  avatarUrl: string
  chooseAvatar: () => void
  signOut: () => Promise<void>
}

export const AuthProfileContext = createContext<AuthProfileSummary | null>(null)
