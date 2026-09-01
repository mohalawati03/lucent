/**
 * Omani texture for the demo world: places, names, banks and employers a
 * property office in Muscat would actually see.
 *
 * Identity numbers are shaped like the real thing and deliberately outside the
 * issued ranges — civil IDs start with 9 (Omani civil IDs are sequential and
 * nowhere near that block) and CR numbers start with 99 (real ones sit around
 * 1,0xx,xxx). The demo must look right in a screenshot without ever carrying a
 * number that belongs to a living person or a registered company.
 */

export type BilingualName = { en: string; ar: string }

export const OMANI_MALE_FIRST: BilingualName[] = [
  { en: "Salim", ar: "سالم" },
  { en: "Khalid", ar: "خالد" },
  { en: "Nasser", ar: "ناصر" },
  { en: "Said", ar: "سعيد" },
  { en: "Hamad", ar: "حمد" },
  { en: "Yousuf", ar: "يوسف" },
  { en: "Talal", ar: "طلال" },
  { en: "Abdullah", ar: "عبدالله" },
  { en: "Sultan", ar: "سلطان" },
  { en: "Majid", ar: "ماجد" },
  { en: "Rashid", ar: "راشد" },
  { en: "Badr", ar: "بدر" },
  { en: "Ali", ar: "علي" },
  { en: "Ibrahim", ar: "إبراهيم" },
  { en: "Mohammed", ar: "محمد" },
  { en: "Hilal", ar: "هلال" },
  { en: "Zahir", ar: "زاهر" },
  { en: "Qais", ar: "قيس" },
  { en: "Amer", ar: "عامر" },
  { en: "Sami", ar: "سامي" },
]

export const OMANI_FEMALE_FIRST: BilingualName[] = [
  { en: "Aisha", ar: "عائشة" },
  { en: "Fatma", ar: "فاطمة" },
  { en: "Muna", ar: "منى" },
  { en: "Zainab", ar: "زينب" },
  { en: "Sharifa", ar: "شريفة" },
  { en: "Amal", ar: "أمل" },
  { en: "Buthaina", ar: "بثينة" },
  { en: "Hind", ar: "هند" },
  { en: "Layla", ar: "ليلى" },
  { en: "Maryam", ar: "مريم" },
  { en: "Salma", ar: "سالمة" },
  { en: "Nawal", ar: "نوال" },
  { en: "Rahma", ar: "رحمة" },
  { en: "Asma", ar: "أسماء" },
]

export const OMANI_FAMILY: BilingualName[] = [
  { en: "Al Habsi", ar: "الحبسي" },
  { en: "Al Balushi", ar: "البلوشي" },
  { en: "Al Rawahi", ar: "الرواحي" },
  { en: "Al Kindi", ar: "الكندي" },
  { en: "Al Maamari", ar: "المعمري" },
  { en: "Al Zadjali", ar: "الزدجالي" },
  { en: "Al Hinai", ar: "الهنائي" },
  { en: "Al Siyabi", ar: "السيابي" },
  { en: "Al Amri", ar: "العامري" },
  { en: "Al Farsi", ar: "الفارسي" },
  { en: "Al Riyami", ar: "الريامي" },
  { en: "Al Busaidi", ar: "البوسعيدي" },
  { en: "Al Harthy", ar: "الحارثي" },
  { en: "Al Shukaili", ar: "الشكيلي" },
  { en: "Al Rashdi", ar: "الراشدي" },
  { en: "Al Wahaibi", ar: "الوهيبي" },
  { en: "Al Mahrouqi", ar: "المحروقي" },
  { en: "Al Saadi", ar: "السعدي" },
  { en: "Al Battashi", ar: "البطاشي" },
  { en: "Al Nabhani", ar: "النبهاني" },
  { en: "Al Ghafri", ar: "الغافري" },
  { en: "Al Jabri", ar: "الجابري" },
  { en: "Al Hajri", ar: "الهاجري" },
  { en: "Al Abri", ar: "العبري" },
]

export type NationalityPool = {
  nationality: string
  first: BilingualName[]
  last: BilingualName[]
  /** Gulf residents hold a resident card number, not a passport, far less often. */
  passportPrefix: string
}

/**
 * Roughly the composition of a Muscat rental book: about half Omani, the rest
 * the expatriate communities that actually live in Al Khuwair and Ruwi.
 */
export const NATIONALITY_POOLS: NationalityPool[] = [
  {
    nationality: "Omani",
    first: [...OMANI_MALE_FIRST, ...OMANI_FEMALE_FIRST],
    last: OMANI_FAMILY,
    passportPrefix: "OM",
  },
  {
    nationality: "Indian",
    first: [
      { en: "Rajesh", ar: "راجيش" },
      { en: "Sunil", ar: "سونيل" },
      { en: "Anil", ar: "أنيل" },
      { en: "Priya", ar: "بريا" },
      { en: "Deepak", ar: "ديباك" },
      { en: "Vinod", ar: "فينود" },
      { en: "Suresh", ar: "سوريش" },
      { en: "Lakshmi", ar: "لاكشمي" },
      { en: "Arun", ar: "أرون" },
      { en: "Manoj", ar: "مانوج" },
    ],
    last: [
      { en: "Kumar", ar: "كومار" },
      { en: "Menon", ar: "مينون" },
      { en: "Nair", ar: "نائير" },
      { en: "Thomas", ar: "توماس" },
      { en: "Pillai", ar: "بيلاي" },
      { en: "Varghese", ar: "فارغيز" },
      { en: "Iyer", ar: "آير" },
      { en: "Reddy", ar: "ريدي" },
      { en: "Sharma", ar: "شارما" },
      { en: "Joseph", ar: "جوزيف" },
    ],
    passportPrefix: "IN",
  },
  {
    nationality: "Pakistani",
    first: [
      { en: "Imran", ar: "عمران" },
      { en: "Asif", ar: "آصف" },
      { en: "Bilal", ar: "بلال" },
      { en: "Faisal", ar: "فيصل" },
      { en: "Nadia", ar: "نادية" },
      { en: "Usman", ar: "عثمان" },
    ],
    last: [
      { en: "Sheikh", ar: "شيخ" },
      { en: "Malik", ar: "مالك" },
      { en: "Qureshi", ar: "قريشي" },
      { en: "Iqbal", ar: "إقبال" },
      { en: "Chaudhry", ar: "تشودري" },
    ],
    passportPrefix: "PK",
  },
  {
    nationality: "Bangladeshi",
    first: [
      { en: "Abdul Rahman", ar: "عبدالرحمن" },
      { en: "Shahin", ar: "شاهين" },
      { en: "Mizanur", ar: "ميزان الرحمن" },
    ],
    last: [
      { en: "Hossain", ar: "حسين" },
      { en: "Islam", ar: "إسلام" },
      { en: "Rahman", ar: "رحمن" },
    ],
    passportPrefix: "BD",
  },
  {
    nationality: "Filipino",
    first: [
      { en: "Maria", ar: "ماريا" },
      { en: "Jose", ar: "خوسيه" },
      { en: "Angelo", ar: "أنجيلو" },
      { en: "Grace", ar: "غريس" },
      { en: "Rowena", ar: "روينا" },
    ],
    last: [
      { en: "Santos", ar: "سانتوس" },
      { en: "Reyes", ar: "رييس" },
      { en: "Cruz", ar: "كروز" },
      { en: "Dela Cruz", ar: "دي لا كروز" },
      { en: "Aquino", ar: "أكينو" },
    ],
    passportPrefix: "PH",
  },
  {
    nationality: "Egyptian",
    first: [
      { en: "Ahmed", ar: "أحمد" },
      { en: "Mostafa", ar: "مصطفى" },
      { en: "Hala", ar: "هالة" },
      { en: "Tarek", ar: "طارق" },
    ],
    last: [
      { en: "Kamel", ar: "كامل" },
      { en: "Abdelaziz", ar: "عبدالعزيز" },
      { en: "Fouad", ar: "فؤاد" },
      { en: "Zaki", ar: "زكي" },
    ],
    passportPrefix: "EG",
  },
  {
    nationality: "Jordanian",
    first: [
      { en: "Rana", ar: "رنا" },
      { en: "Samer", ar: "سامر" },
      { en: "Yara", ar: "يارا" },
    ],
    last: [
      { en: "Al Khatib", ar: "الخطيب" },
      { en: "Haddad", ar: "حداد" },
      { en: "Nabulsi", ar: "النابلسي" },
    ],
    passportPrefix: "JO",
  },
  {
    nationality: "Sudanese",
    first: [
      { en: "Osman", ar: "عثمان" },
      { en: "Mahmoud", ar: "محمود" },
    ],
    last: [
      { en: "Elhadi", ar: "الهادي" },
      { en: "Bashir", ar: "بشير" },
    ],
    passportPrefix: "SD",
  },
  {
    nationality: "British",
    first: [
      { en: "James", ar: "جيمس" },
      { en: "Sarah", ar: "سارة" },
      { en: "Daniel", ar: "دانيال" },
    ],
    last: [
      { en: "Whitfield", ar: "ويتفيلد" },
      { en: "Harper", ar: "هاربر" },
      { en: "Ellis", ar: "إليس" },
    ],
    passportPrefix: "GB",
  },
]

/** Weighting that produces a believable Muscat tenant book. */
export const NATIONALITY_WEIGHTS: readonly (readonly [string, number])[] = [
  ["Omani", 38],
  ["Indian", 22],
  ["Pakistani", 10],
  ["Bangladeshi", 6],
  ["Filipino", 8],
  ["Egyptian", 7],
  ["Jordanian", 4],
  ["Sudanese", 2],
  ["British", 3],
]

export const BANKS: BilingualName[] = [
  { en: "Bank Muscat", ar: "بنك مسقط" },
  { en: "National Bank of Oman", ar: "البنك الوطني العماني" },
  { en: "Bank Dhofar", ar: "بنك ظفار" },
  { en: "Sohar International", ar: "صحار الدولي" },
  { en: "Ahli Bank", ar: "البنك الأهلي" },
  { en: "Oman Arab Bank", ar: "بنك عمان العربي" },
  { en: "Bank Nizwa", ar: "بنك نزوى" },
]

export const EMPLOYERS: string[] = [
  "Petroleum Development Oman",
  "Omantel",
  "Bank Muscat",
  "Ministry of Health",
  "Sultan Qaboos University",
  "Oman Air",
  "Muscat Municipality",
  "Renaissance Services",
  "Galfar Engineering",
  "Al Hassan Group",
  "Oman LNG",
  "Khimji Ramdas",
  "Oman Shapoorji",
  "Muscat Pharmacy",
]

export const VENDORS: string[] = [
  "Al Bahja Electrical Services",
  "Muscat Cool AC Maintenance",
  "Gulf Plumbing Works",
  "Al Riyami Cleaning Services",
  "Nasser Trading & Contracting",
  "Sohar Elevator Services",
  "Al Madina Pest Control",
  "Seeb Glass & Aluminium",
]

export const MAINTENANCE_CASES: { title: string; category: string }[] = [
  { title: "Air conditioner not cooling", category: "ac" },
  { title: "Kitchen sink leaking", category: "plumbing" },
  { title: "Bathroom water heater failed", category: "plumbing" },
  { title: "Corridor light not working", category: "electrical" },
  { title: "Main door lock jammed", category: "carpentry" },
  { title: "Lift stopping between floors", category: "lift" },
  { title: "Damp patch on bedroom ceiling", category: "structural" },
  { title: "Window seal letting in dust", category: "carpentry" },
  { title: "Water pump making noise", category: "plumbing" },
  { title: "Balcony railing loose", category: "structural" },
]

export type BuildingPlan = {
  key: string
  nameEn: string
  nameAr: string
  area: string
  areaAr: string
  addressEn: string
  addressAr: string
  municipalityNumber: string
  plotNumber: string
  yearBuilt: number
  latitude: number
  longitude: number
  /** Rent multiplier against the Muscat baseline; Al Khuwair is 1.0. */
  rentFactor: number
  groundShops: number
  residentialFloors: number
  unitsPerFloor: number
  /** Bedrooms for each unit on a floor, in order. */
  bedroomPattern: number[]
  upperType: "apartment" | "office"
}

/**
 * Six buildings, 142 units. Governorate is Muscat throughout — an office this
 * size works one governorate, and mixing in Dhofar would look like test data.
 */
export const BUILDING_PLANS: BuildingPlan[] = [
  {
    key: "al-noor",
    nameEn: "Al Noor Tower",
    nameAr: "برج النور",
    area: "Al Khuwair",
    areaAr: "الخوير",
    addressEn: "Way 3011, Building 218, Al Khuwair, Muscat",
    addressAr: "سكة 3011، مبنى 218، الخوير، مسقط",
    municipalityNumber: "MCT/BW/04821",
    plotNumber: "218/3011",
    yearBuilt: 2014,
    latitude: 23.588_9,
    longitude: 58.406_2,
    rentFactor: 1,
    groundShops: 2,
    residentialFloors: 6,
    unitsPerFloor: 4,
    bedroomPattern: [2, 2, 1, 3],
    upperType: "apartment",
  },
  {
    key: "bait-al-zahra",
    nameEn: "Bait Al Zahra",
    nameAr: "بيت الزهراء",
    area: "Ruwi",
    areaAr: "روي",
    addressEn: "Way 2909, Building 47, Ruwi High Street, Muscat",
    addressAr: "سكة 2909، مبنى 47، شارع روي، مسقط",
    municipalityNumber: "MCT/RW/01193",
    plotNumber: "47/2909",
    yearBuilt: 2006,
    latitude: 23.591_4,
    longitude: 58.548_7,
    rentFactor: 0.8,
    groundShops: 0,
    residentialFloors: 6,
    unitsPerFloor: 4,
    bedroomPattern: [2, 1, 1, 2],
    upperType: "apartment",
  },
  {
    key: "al-ghubra-heights",
    nameEn: "Al Ghubra Heights",
    nameAr: "مرتفعات الغبرة",
    area: "Al Ghubra North",
    areaAr: "الغبرة الشمالية",
    addressEn: "Way 4102, Building 96, Al Ghubra North, Muscat",
    addressAr: "سكة 4102، مبنى 96، الغبرة الشمالية، مسقط",
    municipalityNumber: "MCT/GH/07714",
    plotNumber: "96/4102",
    yearBuilt: 2018,
    latitude: 23.598_3,
    longitude: 58.383_1,
    rentFactor: 0.95,
    groundShops: 0,
    residentialFloors: 7,
    unitsPerFloor: 4,
    bedroomPattern: [2, 2, 3, 1],
    upperType: "apartment",
  },
  {
    key: "qurum-gardens",
    nameEn: "Qurum Gardens",
    nameAr: "حدائق القرم",
    area: "Qurum",
    areaAr: "القرم",
    addressEn: "Way 3345, Building 12, Qurum, Muscat",
    addressAr: "سكة 3345، مبنى 12، القرم، مسقط",
    municipalityNumber: "MCT/QR/02458",
    plotNumber: "12/3345",
    yearBuilt: 2011,
    latitude: 23.612_7,
    longitude: 58.470_4,
    rentFactor: 1.15,
    groundShops: 0,
    residentialFloors: 5,
    unitsPerFloor: 4,
    bedroomPattern: [3, 2, 2, 3],
    upperType: "apartment",
  },
  {
    key: "mawaleh-residences",
    nameEn: "Mawaleh Residences",
    nameAr: "مساكن المعبيلة",
    area: "Al Mawaleh South",
    areaAr: "المعبيلة الجنوبية",
    addressEn: "Way 5502, Building 331, Al Mawaleh South, Muscat",
    addressAr: "سكة 5502، مبنى 331، المعبيلة الجنوبية، مسقط",
    municipalityNumber: "MCT/MW/09032",
    plotNumber: "331/5502",
    yearBuilt: 2020,
    latitude: 23.663_5,
    longitude: 58.166_2,
    rentFactor: 0.85,
    groundShops: 0,
    residentialFloors: 6,
    unitsPerFloor: 4,
    bedroomPattern: [1, 2, 2, 1],
    upperType: "apartment",
  },
  {
    key: "bausher-plaza",
    nameEn: "Bausher Plaza",
    nameAr: "بلازا بوشر",
    area: "Bausher",
    areaAr: "بوشر",
    addressEn: "Way 2711, Building 5, Bausher, Muscat",
    addressAr: "سكة 2711، مبنى 5، بوشر، مسقط",
    municipalityNumber: "MCT/BS/05560",
    plotNumber: "5/2711",
    yearBuilt: 2016,
    latitude: 23.573_9,
    longitude: 58.400_8,
    rentFactor: 0.9,
    groundShops: 4,
    residentialFloors: 4,
    unitsPerFloor: 4,
    bedroomPattern: [0, 0, 0, 0],
    upperType: "office",
  },
]

/** Monthly baseline in OMR before the area factor, keyed by what is let. */
export const BASE_RENT_OMR: Record<string, number> = {
  studio: 150,
  bed1: 210,
  bed2: 320,
  bed3: 460,
  shop: 380,
  office: 340,
}
