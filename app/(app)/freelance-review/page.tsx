import { redirect } from 'next/navigation'

/** Legacy page URL; review APIs retain their independent staff role gates. */
export default function LegacyCreatorReviewPage() {
  redirect('/creator-space')
}
