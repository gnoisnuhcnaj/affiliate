'use client'

import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/motion/tabs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel, FieldError } from '@/components/ui/field'
import { InputGroup, InputGroupInput, InputGroupAddon } from '@/components/ui/input-group'
import { canonicalDriveFileUrl } from '@/lib/creator-space-types'
import { type CreatorSpaceMediaFormat } from '@/lib/creator-space-media-links'
import type { LinkValidation } from '@/hooks/use-creator-link-validation'
import { CreatorLinkStatusIcon } from './creator-link-status-icon'

export function CreatorSpaceMediaLinkFields({ format, links, attempted, onFormatChange, onLinksChange, validation, changedSlides, automatic = false }: {
  format?: CreatorSpaceMediaFormat; automatic?: boolean; links: string[]; attempted: boolean; validation?: LinkValidation[]; changedSlides?: boolean[]
  onFormatChange?: (format: CreatorSpaceMediaFormat) => void; onLinksChange: (links: string[]) => void
}) {
  const choices = [{ value: 'single_photo', label: 'Single Photo' }, { value: 'reel', label: 'Reel' }, { value: 'carousel', label: 'Carousel' }] as const
  const fields = (kind: CreatorSpaceMediaFormat) => <div className="flex flex-col gap-4">
    {links.map((link, index) => {
      let error = ''
      try {
        const canonical = canonicalDriveFileUrl(link)
        if (links.slice(0, index).some(previous => { try { return canonicalDriveFileUrl(previous) === canonical } catch { return false } })) error = 'File ini sudah dipakai pada slide sebelumnya.'
      } catch { error = link.trim() ? 'Gunakan link file Google Drive publik, bukan folder.' : 'Link wajib diisi.' }
      const check = validation?.[index]
      if (check?.status === 'error') error = check.error?.includes('File Drive belum dapat diverifikasi') ? 'Periksa link dan akses publik.' : check.error ?? 'Link belum dapat diperiksa.'
      if (attempted && !error && check && check.status !== 'valid') error = 'Tunggu pemeriksaan link selesai sebelum mengirim.'
      const invalid = !!error && (attempted || check?.status === 'error')
      const id = `submission-${automatic ? 'auto' : kind}-link-${index}`
      return <Field key={id} className="settings-required" data-invalid={invalid}>
        <div className="flex items-center justify-between gap-2"><FieldLabel htmlFor={id}>{kind === 'carousel' ? `Slide ${index + 1}${index === 0 ? ' · Cover' : ''}` : automatic ? 'Link Media Google Drive' : kind === 'reel' ? 'Link Video Google Drive' : 'Link Foto Google Drive'}</FieldLabel>{changedSlides?.[index] && <Badge variant="secondary">Hasil revisi</Badge>}{(automatic ? links.length > 1 : kind === 'carousel' && links.length > 2) && <Button type="button" size="sm" variant="ghost" aria-label={`Hapus Slide ${index + 1}`} onClick={() => onLinksChange(links.filter((_, slot) => slot !== index))}>Hapus</Button>}</div>
        <InputGroup><InputGroupInput id={id} placeholder="Tempel link Google Drive" value={link} onChange={event => onLinksChange(links.map((value, slot) => slot === index ? event.target.value : value))} aria-invalid={invalid} aria-describedby={invalid ? `${id}-error` : undefined} />{check && check.status !== 'idle' && <InputGroupAddon align="inline-end"><CreatorLinkStatusIcon status={check.status} /></InputGroupAddon>}</InputGroup>
        {invalid && <FieldError id={`${id}-error`} className="block truncate" title={error}>{error}</FieldError>}
      </Field>
    })}
    {(automatic || kind === 'carousel') && <Button type="button" size="sm" variant="outline" disabled={links.length >= 20} onClick={() => onLinksChange([...links, ''])}>{automatic ? '+ Tambah Media' : '+ Tambah Slide'}</Button>}
  </div>
  return <Field>
    {!automatic && <FieldLabel>Format Konten</FieldLabel>}
    {automatic ? fields(links.length > 1 ? 'carousel' : format ?? 'single_photo') : <Tabs value={format} variant="pill" onValueChange={value => { if (value === 'single_photo' || value === 'reel' || value === 'carousel') onFormatChange?.(value) }}>
      <TabsList aria-label="Format konten">{choices.map(choice => <TabsTrigger key={choice.value} value={choice.value}>{choice.label}</TabsTrigger>)}</TabsList>
      {choices.map(choice => <TabsContent key={choice.value} value={choice.value}>{choice.value === format && fields(choice.value)}</TabsContent>)}
    </Tabs>}
    <p className="text-sm text-muted-foreground">Akses setiap link harus “Anyone with the link”</p>
    {format === 'carousel' && <p className="text-sm text-muted-foreground">Carousel bisa mix foto/video; maksimal 20 slide</p>}
  </Field>
}
