/** Every country and territory with a two-letter code of its own. */
const CODES =
  'ADAEAFAGAIALAMAOAQARASATAUAWAXAZBABBBDBEBFBGBHBIBJBLBMBNBOBQBRBSBTBVBWBYBZCACCCDCFCGCHCICKCLCMCNCOCRCUCVCWCXCYCZ' +
  'DEDJDKDMDODZECEEEGEHERESETFIFJFKFMFOFRGAGBGDGEGFGGGHGIGLGMGNGPGQGRGSGTGUGWGYHKHMHNHRHTHUIDIEILIMINIOIQIRISIT' +
  'JEJMJOJPKEKGKHKIKMKNKPKRKWKYKZLALBLCLILKLRLSLTLULVLYMAMCMDMEMFMGMHMKMLMMMNMOMPMQMRMSMTMUMVMWMXMYMZ' +
  'NANCNENFNGNINLNONPNRNUNZOMPAPEPFPGPHPKPLPMPNPRPSPTPWPYQARERORSRURWSASBSCSDSESGSHSISJSKSLSMSNSOSRSSSTSVSXSYSZ' +
  'TCTDTFTGTHTJTKTLTMTNTOTRTTTVTWTZUAUGUMUSUYUZVAVCVEVGVIVNVUWFWSXKYEYTZAZMZW'
export const COUNTRIES: string[] = CODES.match(/../g)!

const official = new Intl.DisplayNames(['en'], { type: 'region' })
const FRIENDLY: Record<string, string> = {
  CD: 'DR Congo', CG: 'Congo', HK: 'Hong Kong', MM: 'Myanmar', MO: 'Macao', PS: 'Palestine', TR: 'Turkey',
}
export const countryName = (code: string): string => FRIENDLY[code] ?? official.of(code) ?? code

const plain = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f.'’]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\bst\b/g, 'saint')
    .replace(/[^a-z]+/g, ' ')
    .trim()
    .replace(/^the /, '')

/** Other names for them, and for the people from there. */
const ALSO: Record<string, string> = {
  AE: 'uae,emirates,emirati', AF: 'afghan', AR: 'argentine,argentinian', AU: 'australian', AT: 'austrian', BA: 'bosnia,bosnian', BD: 'bangladeshi',
  BE: 'belgian', BR: 'brazilian', CA: 'canadian', CD: 'democratic republic of the congo,drc,congo kinshasa,congolese', CG: 'republic of the congo,congo brazzaville',
  CH: 'swiss', CI: 'ivory coast,ivorian', CL: 'chilean', CN: 'chinese', CO: 'colombian,columbia', CU: 'cuban', CV: 'cabo verde', CY: 'cypriot',
  CZ: 'czech republic,czech,czechoslovakia', DE: 'german,west germany,east germany', DK: 'danish', DO: 'dominican', DZ: 'algerian', EG: 'egyptian',
  ES: 'spanish', ET: 'ethiopian', FI: 'finnish', FR: 'french',
  GB: 'uk,britain,great britain,british,england,english,scotland,scottish,wales,welsh,northern ireland,northern irish',
  GH: 'ghanaian', GR: 'greek', HT: 'haitian', HU: 'hungarian', ID: 'indonesian', IE: 'republic of ireland,eire,irish', IL: 'israeli', IN: 'indian',
  IQ: 'iraqi', IR: 'iranian,persia,persian', IS: 'icelandic', IT: 'italian', JM: 'jamaican', JP: 'japanese', KE: 'kenyan',
  KR: 'korea,korean,south korean,republic of korea', LB: 'lebanese', LK: 'sri lankan', MA: 'moroccan', MK: 'macedonia', MM: 'burma,burmese', MX: 'mexican',
  MY: 'malaysian', NG: 'nigerian', NL: 'holland,dutch', NO: 'norwegian', NZ: 'new zealander,aotearoa', PE: 'peruvian', PH: 'filipino,filipina', PK: 'pakistani',
  PL: 'polish', PS: 'palestinian', PT: 'portuguese', RO: 'romanian', RS: 'serbian,yugoslavia', RU: 'russian,soviet union,ussr,russian federation',
  SE: 'swedish', SG: 'singaporean', SO: 'somali', SY: 'syrian', SZ: 'swaziland', TH: 'thai', TL: 'east timor', TR: 'turkiye,turkish',
  TT: 'trinidad,trinidadian,tobago', TW: 'taiwanese', UA: 'ukrainian', US: 'usa,america,american,united states of america,u s a,u s', UY: 'uruguayan',
  VA: 'vatican', VE: 'venezuelan', VN: 'vietnamese,viet nam', YE: 'yemeni', ZA: 'south african', ZW: 'zimbabwean',
}

let index: Map<string, string> | undefined

/** The country a person meant: "America", "England" and "Czech Republic" are US, GB and CZ. Null when it isn't one. */
export function countryCode(said: string): string | null {
  index ??= new Map([
    ...COUNTRIES.flatMap((c): [string, string][] => [[plain(official.of(c) ?? c), c], [plain(countryName(c)), c]]),
    ...Object.entries(ALSO).flatMap(([c, names]) => names.split(',').map((n): [string, string] => [plain(n), c])),
  ])
  const whole = index.get(plain(said))
  if (whole) return whole
  const code = said.trim()
  if (/^[A-Z]{2}$/.test(code) && COUNTRIES.includes(code)) return code
  // "Nigeria / USA" and "British-American" name two. The first is where they started.
  for (const part of said.split(/[,;/|(&–—-]|\band\b/i)) {
    const found = index.get(plain(part))
    if (found) return found
  }
  return null
}
