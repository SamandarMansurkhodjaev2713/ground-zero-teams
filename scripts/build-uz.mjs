// Rebuild the Uzbek page from the Russian layout. New untranslated copy stops the build.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const docs = new URL('../docs/', import.meta.url);
const source = await readFile(new URL('index.html', docs), 'utf8');
const translations = new Map([
  ['GroundZero — рабочие пространства для команд в Ташкенте', 'GroundZero — Toshkentda jamoalar uchun ish joylari'],
  ['Коворкинг GroundZero в Ташкенте. Отдельные офисы, рабочие места в открытой зоне и переговорные для команд. Филиалы Kitob Olami, Minor и Sharq.', 'Toshkentdagi GroundZero kovorkingida alohida ofislar, ochiq zonadagi ish joylari va uchrashuv xonalari bor. Filiallar: Kitob Olami, Minor va Sharq.'],
  ['GroundZero — рабочее пространство для вашей команды', 'GroundZero — jamoangiz uchun ish joyi'],
  ['Отдельные офисы и рабочие места в открытой зоне коворкинга GroundZero. Три филиала в Ташкенте.', 'GroundZero kovorkingida alohida ofislar va ochiq zonadagi ish joylari. Toshkentda uchta filial.'],
  ['Перейти к содержанию', 'Asosiy mazmunga oʻtish'],
  ['Меню', 'Menyu'],
  ['Язык сайта', 'Sayt tili'],
  ['GroundZero, в начало страницы', 'GroundZero, sahifa boshiga qaytish'],
  ['Основная навигация', 'Asosiy menyu'],
  ['Преимущества', 'Afzalliklar'],
  ['Локации', 'Filiallar'],
  ['Заявка', 'Ariza'],
  ['Позвонить в GroundZero, +998 90 955 99 69', 'GroundZero telefon raqami, +998 90 955 99 69'],
  ['GroundZero для бизнеса', 'Biznes uchun GroundZero'],
  ['<span class="headline-line">Рабочее пространство</span>', '<span class="headline-line">Jamoangiz uchun</span>'],
  ['<span class="headline-line">для вашей <em>команды</em>', '<span class="headline-line"><em>ish joyi</em>'],
  ['Арендуйте отдельный офис или рабочие места в открытой зоне коворкинга GroundZero в Ташкенте. Условия аренды подберём под задачи команды.', 'Toshkentdagi GroundZero kovorkingida alohida ofis yoki ochiq zonadagi ish joylarini ijaraga oling. Ijara shartlarini jamoangiz ehtiyojiga moslaymiz.'],
  ['Подобрать пространство', 'Ish joyini tanlash'],
  ['Фотографии пространств GroundZero', 'GroundZero filiallarining suratlari'],
  ['Синий амфитеатр Kitob Olami с жёлтым полукруглым диваном', 'Kitob Olami filialidagi moviy amfiteatr va sariq yarim doira shaklidagi divan'],
  ['Рабочая зона Minor с панорамными окнами', 'Minor filialidagi katta derazali ish maydoni'],
  ['Переговорная в филиале Sharq', 'Sharq filialidagi uchrashuv xonasi'],
  ['Ташкент / Ивент-зона', 'Toshkent / Tadbirlar zali'],
  ['Предыдущая фотография', 'Oldingi surat'],
  ['Следующая фотография', 'Keyingi surat'],
  ['Всё для работы <br>уже на месте', 'Ish uchun hamma narsa <br>tayyor'],
  ['Начните с нужного количества столов или выберите отдельный офис для всей команды.', 'Kerakli miqdorda ish stoli oling yoki butun jamoangiz uchun alohida ofis tanlang.'],
  ['Готовые места', 'Tayyor ish joylari'],
  ['Меблированные офисы и столы в открытых рабочих зонах.', 'Mebel bilan jihozlangan ofislar va ochiq maydondagi ish stollari.'],
  ['Быстрый интернет', 'Tezkor internet'],
  ['Оптоволоконное подключение до 1 Гбит/с для звонков и работы с файлами.', 'Videoqoʻngʻiroqlar va fayllar bilan ishlash uchun 1 Gbit/s gacha tezlikdagi optik internet.'],
  ['Переговорные', 'Uchrashuv xonalari'],
  ['Отдельные комнаты для встреч, презентаций и командных обсуждений.', 'Uchrashuv, taqdimot va jamoaviy muhokamalar uchun alohida xonalar.'],
  ['Инфраструктура', 'Qulayliklar'],
  ['Кухни с кофе-баром, зоны отдыха, принтеры и сканеры.', 'Qahva bari bor oshxonalar, dam olish joylari, printer va skanerlar.'],
  ['Три локации', 'Uchta filial'],
  ['Пространства в трёх районах Ташкента. Выберите удобное для команды.', 'Toshkentning uch tumanidan jamoangizga qatnash qulay boʻlgan filialni tanlang.'],
  ['Где будем работать', 'Qayerda ishlaymiz'],
  ['Свободные площади и условия аренды уточнит менеджер выбранного филиала.', 'Tanlagan filialingiz menejeri boʻsh joylar va ijara shartlari haqida maʼlumot beradi.'],
  ['Открытый офис Kitob Olami с книжными полками', 'Kitob Olami filialidagi kitob javonlari oʻrnatilgan ochiq ofis'],
  ['Мирзо-Улугбекский район', 'Mirzo Ulugʻbek tumani'],
  ['Открытая рабочая зона с библиотекой, частные офисы и четыре переговорные.', 'Kutubxonali ochiq ish maydoni, alohida ofislar va toʻrtta uchrashuv xonasi.'],
  ['ул. Мустакиллик, 6/7', 'Mustaqillik koʻchasi, 6/7'],
  ['Светлое рабочее пространство филиала Minor', 'Minor filialining yorugʻ ish maydoni'],
  ['Юнусабадский район', 'Yunusobod tumani'],
  ['Офисы и рабочие места рядом с залом для выступлений и встреч сообщества.', 'Ofis va ish joylari yonida taqdimotlar va hamjamiyat uchrashuvlari uchun zal bor.'],
  ['Ц-6, массив Минор, 57', 'Minor mavzesi (C-6), 57'],
  ['Интерьер переговорной Sharq с настенным панно', 'Sharq filialidagi devoriy panno bilan bezatilgan uchrashuv xonasi'],
  ['Яшнабадский район', 'Yashnobod tumani'],
  ['Отдельные офисы для команд, три переговорные и кухня с кофе-баром.', 'Jamoalar uchun alohida ofislar, uchta uchrashuv xonasi va qahva bari bor oshxona.'],
  ['2-й проезд Тараккиёт, 33', 'Taraqqiyot 2-tor koʻchasi, 33'],
  ['Заявка на аренду', 'Ijara uchun ariza'],
  ['Закрыть форму заявки', 'Ariza oynasini yopish'],
  ['Подберём пространство для вашей команды', 'Jamoangizga mos joy topamiz'],
  ['Оставьте заявку, и наша команда свяжется с вами, чтобы подобрать подходящее пространство.', 'Ariza qoldiring. Jamoamiz siz bilan bogʻlanib, mos ish joyini tanlashga yordam beradi.'],
  ['Данные для подбора пространства', 'Ish joyini tanlash uchun maʼlumotlar'],
  ['Имя и фамилия', 'Ism va familiya'],
  ['Как к вам обращаться', 'Ismingiz va familiyangiz'],
  ['Номер телефона', 'Telefon raqami'],
  ['Название компании', 'Kompaniya nomi'],
  ['Ваша компания', 'Kompaniyangiz nomi'],
  ['Желаемая площадь, м²', 'Kerakli maydon, m²'],
  ['Например, 80', 'Masalan, 80'],
  ['Ваш сайт', 'Veb-saytingiz'],
  ['Я соглашаюсь на обработку персональных данных GroundZero для связи по моей заявке.', 'Arizam yuzasidan men bilan bogʻlanishi uchun GroundZero shaxsiy maʼlumotlarimga ishlov berishiga roziman.'],
  ['Оставить заявку', 'Ariza qoldirish'],
  ['Онлайн-приём заявок скоро откроется. Пока подбор пространства можно обсудить с менеджером по телефону.', 'Tez orada sayt orqali ariza berish mumkin boʻladi. Hozircha mos joy tanlash uchun menejerimizga qoʻngʻiroq qiling.'],
  ['Основной сайт', 'Asosiy sayt'],
  ['Ташкент, Узбекистан', 'Toshkent, Oʻzbekiston'],
]);

let html = source.replace('<html lang="ru">', '<html lang="uz">')
  .replace('content="ru_RU"', 'content="uz_UZ"');

// Only the active locale changes; each language retains the same public SEO alternate.
const canonicalTag = source.match(/<link\b(?=[^>]*rel="canonical")[^>]*>/)?.[0];
const ruUrl = canonicalTag?.match(/href="([^"]+)"/)?.[1];
if (!ruUrl) throw new Error('Missing Russian canonical URL');
const uzUrl = new URL('uz/', ruUrl).href;
html = html.replace(canonicalTag, '<link rel="canonical" href="' + uzUrl + '">');
if (html.includes('property="og:url"')) {
  html = html.replace(/(<meta property="og:url" content=")[^"]+"/, '$1' + uzUrl + '"');
} else {
  html = html.replace('  <meta property="og:type"', '  <meta property="og:url" content="' + uzUrl + '">\n  <meta property="og:type"');
}

html = html.replace(/<a\b[^>]*\bhreflang="(ru|uz)"[^>]*>/g, (tag, language) => {
  const localized = tag.replace(/\shref="[^"]*"/, ' href="' + (language === 'ru' ? '../' : './') + '"')
    .replace(/\saria-current="[^"]*"/, '');
  return language === 'uz' ? localized.replace(/>$/, ' aria-current="page">') : localized;
});

for (const [ru, uz] of [...translations].sort((a, b) => b[0].length - a[0].length)) {
  html = html.replaceAll(ru, uz);
}
const missing = html.match(/[^<>"]*[А-Яа-яЁё][^<>"]*/g);
if (missing) throw new Error('Missing Uzbek translations:\n' + [...new Set(missing)].join('\n'));

html = html.replaceAll(/((?:href|src|data-src|srcset)=")(assets\/|styles\.css|config\.js|app\.js)/g, '$1../$2');
html = html.replace('<script defer src="../app.js">', '<script defer src="strings.js"></script>\n  <script defer src="../app.js">');
await mkdir(new URL('uz/', docs), { recursive: true });
await writeFile(new URL('uz/index.html', docs), html);
