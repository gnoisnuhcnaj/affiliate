interface CopyDependencies {
  writeText?: (text: string) => Promise<void>
  select: () => void
  copySelected: () => boolean
}

/** Fall back to the visible read-only field when browser clipboard permission fails. */
export async function copyInvitationLink(text: string, dependencies: CopyDependencies): Promise<boolean> {
  try {
    if (dependencies.writeText) {
      await dependencies.writeText(text)
      return true
    }
  } catch { /* Keep the same invitation; attempt copying its selected field. */ }
  try {
    dependencies.select()
    return dependencies.copySelected()
  } catch { return false }
}
