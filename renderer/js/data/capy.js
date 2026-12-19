// Capy's own emoji: 50 faces and gestures, each with its name and search words in English and
// Portuguese, and its name in Spanish and Arabic. Only a name travels (`:capy-laugh:` in a message,
// `capy:laugh` in a reaction); the art is here in every Capy (data/capy-art.js), so nothing is a file.
import { lang } from '../i18n.js'
import { CAPY_ART } from './capy-art.js'

// id|English name|Portuguese name|words in both languages
const PACK = `
laugh|Laughing|Rindo|lol haha funny laugh laughing smile rir risada rindo engraçado engraçada
laugh-cry|Laughing to tears|Rindo até chorar|laugh cry crying tears lol haha rir chorar chorando lágrimas gargalhada
love|In love|Apaixonado|love heart hearts apaixonado apaixonada amor coração corações
kiss|Kiss|Beijo|kiss kissing lips beijo beijar beijinho lábios
wink|Wink|Piscando|wink winking piscando piscadela olho
smirk|Smirk|Sorriso maroto|smirk smug maroto malicioso sorriso safado
blush|Blushing|Corado|blush blushing shy corado corada timidez vergonha
hot|Hot|Com calor|hot horny sweat quente calor tesão safado suor
devil|Little devil|Diabinho|devil evil horns diabinho diabo malicioso chifres
angry|Angry|Bravo|angry mad grumpy bravo brava irritado irritada raiva
sad|Sad|Triste|sad unhappy triste chateado chateada
cry|Crying|Chorando|cry crying tears chorando choro lágrimas triste
shock|Shocked|Chocado|shock shocked surprised wow chocado surpreso surpresa uau
think|Thinking|Pensando|think thinking hmm idea pensando pensativo refletindo ideia
facepalm|Facepalm|Cara na mão|facepalm face palm cara na mão vergonha
shrug|Shrug|De ombros|shrug whatever ombros de ombros tanto faz
sleepy|Sleepy|Sonolento|sleepy sleep tired sonolento sono cansado dormir
cool|Cool|Estiloso|cool shades sunglasses estiloso óculos escuros
party|Party|Festa|party celebrate birthday festa comemorar aniversário parabéns
clap|Clapping|Palmas|clap clapping applause palmas aplausos parabéns
thumbs-up|Thumbs up|Joinha|thumbs up yes ok joinha positivo curtir
thumbs-down|Thumbs down|Joinha para baixo|thumbs down no nope joinha para baixo negativo
ok|OK|Certo|ok okay certo beleza joinha
pray|Please|Por favor|pray please thanks por favor obrigado obrigada rezar
hi|Hi|Oi|hi hello hey oi olá
bye|Bye|Tchau|bye goodbye tchau até mais
coffee|Coffee|Café|coffee cup café cafezinho
hot-spring|Hot spring|Águas termais|hot spring bath onsen águas termais banho piscina
mute|On mute|No mudo|mute muted microphone mic no mudo microfone mudo
brb|BRB|Já volto|brb be right back já volto volto logo
eat|Eating|Comendo|eat eating food lunch hungry meal dinner comendo comer comida almoço fome janta refeição
read|Reading|Lendo|read reading book study lendo ler livro estudo leitura
code|Coding|Programando|code coding program laptop dev programando código programa programação computador
music|Music|Música|music listening song note música ouvir som nota cantinho
rain|Rain|Chuva|rain rainy weather chuva tempo chuvoso
snow|Snow|Neve|snow snowy winter neve inverno nevando
star|Starstruck|Deslumbrado|star stars wow starstruck estrela estrelas uau deslumbrado
question|Question|Dúvida|question asking doubt dúvida pergunta perguntando
rocket|Rocket|Foguete|rocket launch ship foguete lançar lançamento
clock|Time|Hora|clock time late soon relógio tempo hora atrasado
medal|Medal|Medalha|medal award win medalha prêmio vitória
money|Money|Dinheiro|money rich cash pay dinheiro rico grana pagando
idea|Idea|Ideia|idea bulb ideia lâmpada
shh|Quiet|Silêncio|shh quiet secret silêncio quieto segredo
sigh|Relieved|Aliviado|sigh relief calm aliviado alívio calmo
phone|Call|Ligação|phone call ring telefone ligação chamando
camera|Photo|Foto|camera photo snapshot câmera foto fotografando
sick|Sick|Doente|sick ill fever doente febre mal
focus|Focus|Foco|focus looking search foco procurando olhando
cheer|Cheer|Viva|cheer yay hooray viva oba alegria
`

// id|Spanish name|Arabic name (the names the screen reader and the search take in those languages)
const OTHER_NAMES = `
laugh|Riendo|يضحك
laugh-cry|Llorando de risa|يضحك حتى البكاء
love|Enamorado|واقع في الحب
kiss|Beso|قبلة
wink|Guiño|يغمز
smirk|Sonrisa pícara|ابتسامة ماكرة
blush|Sonrojado|يخجل
hot|Con calor|حرّ
devil|Diablillo|شيطان صغير
angry|Enojado|غاضب
sad|Triste|حزين
cry|Llorando|يبكي
shock|Sorprendido|مصدوم
think|Pensando|يفكّر
facepalm|Mano en la cara|يضرب جبهته
shrug|Encogerse de hombros|يهزّ كتفيه
sleepy|Con sueño|نعسان
cool|Genial|رائق
party|Fiesta|حفلة
clap|Aplaudiendo|تصفيق
thumbs-up|Pulgar arriba|إعجاب
thumbs-down|Pulgar abajo|عدم إعجاب
ok|Listo|تمام
pray|Por favor|من فضلك
hi|Hola|مرحبًا
bye|Adiós|مع السلامة
coffee|Café|قهوة
hot-spring|Aguas termales|ينابيع ساخنة
mute|En silencio|الميكروفون مكتوم
brb|Ya vuelvo|سأعود حالًا
eat|Comiendo|يأكل
read|Leyendo|يقرأ
code|Programando|يبرمج
music|Música|موسيقى
rain|Lluvia|مطر
snow|Nieve|ثلج
star|Deslumbrado|مبهور
question|Duda|سؤال
rocket|Cohete|صاروخ
clock|Hora|الوقت
medal|Medalla|ميدالية
money|Dinero|مال
idea|Idea|فكرة
shh|Silencio|هدوء
sigh|Aliviado|مرتاح
phone|Llamada|اتصال
camera|Foto|صورة
sick|Enfermo|مريض
focus|Enfoque|تركيز
cheer|Ánimo|هتاف
`
const OTHER = Object.fromEntries(
  OTHER_NAMES.trim()
    .split('\n')
    .map((line) => {
      const [id, es, ar] = line.split('|')
      return [id, { es, ar }]
    })
)

export const CAPY = PACK.trim()
  .split('\n')
  .map((line) => {
    const [id, name, namePt, words] = line.split('|')
    const { es = '', ar = '' } = OTHER[id] || {}
    return { id, name, namePt, nameEs: es, nameAr: ar, words, art: CAPY_ART[id] }
  })

export const CAPY_IDS = CAPY.map((item) => item.id)
const BY_ID = new Map(CAPY.map((item) => [item.id, item]))

export function capyOf(id) {
  return BY_ID.get(id) || null
}

export function nameOf(id) {
  const item = BY_ID.get(id)
  if (!item) return id
  return (
    (lang === 'pt-BR'
      ? item.namePt
      : lang === 'es'
        ? item.nameEs
        : lang === 'ar'
          ? item.nameAr
          : '') || item.name
  )
}

const TOKEN = /:capy-([a-z0-9]+(?:-[a-z0-9]+)*):/g

export function capyToken(id) {
  return `:capy-${id}:`
}

export function capyTokens(text) {
  return [...String(text).matchAll(TOKEN)].map((match) => ({
    id: match[1],
    token: match[0],
    at: match.index
  }))
}

// A text for where nothing can be drawn (a room's preview, a reply's quote, a notification):
// each Capy name this app knows as its name in brackets, any other as typed
export function capyAsText(text) {
  return String(text).replace(TOKEN, (token, id) => (BY_ID.has(id) ? `[${nameOf(id)}]` : token))
}

// A message that is nothing but Capy emoji (and spaces): it shows them big, like an emoji alone
export function onlyCapy(text) {
  const tokens = capyTokens(text)
  if (tokens.length === 0 || tokens.some((token) => !BY_ID.has(token.id))) return false
  let rest = ''
  let at = 0
  for (const token of tokens) {
    rest += text.slice(at, token.at)
    at = token.at + token.token.length
  }
  rest += text.slice(at)
  return rest.trim() === ''
}

const fold = (text) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

export function searchCapy(query) {
  const needle = fold(query.trim())
  if (!needle) return []
  return CAPY.filter((item) =>
    fold(
      item.name + ' ' + item.namePt + ' ' + item.nameEs + ' ' + item.nameAr + ' ' + item.words
    ).includes(needle)
  )
}
