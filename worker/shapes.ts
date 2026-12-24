import { z } from 'zod'
import { CHARMS, RIBBONS, type CharmName, type RibbonColour } from '../shared/types.ts'

const text = (max: number) => z.string().trim().max(max)
const maybe = <T extends z.ZodType>(t: T) => t.nullish().transform((v) => v ?? null)
const day = z.string().regex(/^\d{4}(-\d{2}(-\d{2})?)?$/)

export const readerId = z.union([z.literal(1), z.literal(2)])
export const status = z.enum(['want', 'reading', 'read', 'stopped'])

export const readerShape = z.object({
  name: text(30).min(1),
  ribbon: z.enum(Object.keys(RIBBONS) as [RibbonColour, ...RibbonColour[]]),
  charm: z.enum(CHARMS as unknown as [CharmName, ...CharmName[]]),
})

export const setupShape = z.object({
  name: text(60).min(1),
  readers: z.tuple([readerShape, readerShape]),
  me: readerId,
})

export const foundShape = z.object({
  title: text(400).min(1),
  authors: text(300).default(''),
  series: maybe(text(200)),
  seriesNo: maybe(text(20)),
  isbn: maybe(z.string().regex(/^97[89]\d{10}$/)),
  pages: maybe(z.number().int().min(1).max(20000)),
  year: maybe(z.number().int().min(-3000).max(2200)),
  genre: maybe(text(60)),
  coverUrl: maybe(text(1000)),
})

export const addShape = z.object({
  book: foundShape,
  home: z.boolean().default(false),
  readBy: z.array(readerId).max(2).default([]),
  wantedBy: z.array(readerId).max(2).default([]),
})

export const editShape = foundShape.partial().extend({ spine: text(20).nullable().optional() })

export const readingShape = z.object({
  status,
  startedOn: maybe(day),
  finishedOn: maybe(day),
  rating: maybe(z.number().int().min(1).max(10)),
  note: maybe(text(4000)),
})

export const importShape = z.object({
  importId: z.uuid(),
  kind: z.enum(['libby', 'ku', 'log']),
  items: z
    .array(
      foundShape.extend({
        kind: z.enum(['libby', 'ku', 'kindle', 'log']),
        externalId: text(200).min(1),
        url: maybe(z.url({ protocol: /^https$/ }).max(1000)),
        format: maybe(text(60)),
        current: z.boolean().default(true),
        dueOn: maybe(day),
        readers: z.array(readerId).min(1).max(2),
        status: maybe(status),
        startedOn: maybe(day),
        finishedOn: maybe(day),
        rating: maybe(z.number().int().min(1).max(10)),
        note: maybe(text(4000)),
        atHome: z.boolean().default(false),
      }),
    )
    .max(200),
  /** Every Kindle Unlimited loan right now. Any other one we know about has gone back. */
  kuNow: z.array(text(40)).max(5000).optional(),
  libbyUrl: text(500).optional(),
})
export type ImportBody = z.infer<typeof importShape>
