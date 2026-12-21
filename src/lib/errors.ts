const MAP: [RegExp, string][] = [
  [/BLOCKED/, 'Аккаунт бұғатталған. Мектеп әкімшілігіне хабарласыңыз.'],
  [/LESSON_LOCKED/, 'Бұл сабақ әлі жабық. Алдыңғы сабақты толық аяқтаңыз.'],
  [/VIDEO_NOT_COMPLETED/, 'Алдымен видеосабақты соңына дейін көріңіз.'],
  [/TOO_FAST/, 'Тым жиі әрекет. Бірнеше секундтан кейін қайталаңыз.'],
  [/EMPTY_TEST/, 'Бұл тестте сұрақтар жоқ.'],
  [/STUDENT_NOT_FOUND/, 'Мұндай нөмірмен оқушы табылмады.'],
  [/INVALID_PHONE/, 'Телефон нөмірі дұрыс емес.'],
  [/NEED_TWO_OPTIONS/, 'Кемінде 2 жауап нұсқасы болуы керек.'],
  [/NEED_ONE_CORRECT/, 'Дәл бір дұрыс жауап белгілеңіз.'],
  [/EMPTY_QUESTION/, 'Сұрақ мәтінін енгізіңіз.'],
  [/INVALID_NAME/, 'Аты-жөні дұрыс емес (1–60 таңба).'],
  [/INVALID_TITLE/, 'Тақырыпты енгізіңіз (1–200 таңба).'],
  [/INVALID_DESCRIPTION/, 'Сипаттама тым ұзын (2000 таңбадан аспауы керек).'],
  [/INVALID_STATUS/, 'Күй мәні дұрыс емес.'],
  [/INVALID_KIND/, 'Құжат түрі дұрыс емес.'],
  [/INVALID_PATH/, 'Файл жолы дұрыс емес.'],
  [/INVALID_PERIOD/, 'Кезең аяқталу күні басталу күнінен ерте болмауы керек.'],
  [/INVALID_PRIORITY/, 'Тапсырма басымдығы дұрыс емес.'],
  [/FILE_TOO_LARGE/, 'Файл тым үлкен (10 МБ-тан аспауы керек).'],
  [/SIGNUP_FAILED/, 'Аккаунт жасау мүмкін болмады. Деректерді тексеріңіз.'],
  [/DIRECTOR_NOT_APPROVED/, 'Бұл телефон нөмірі директор ретінде алдын ала бекітілмеген.'],
  [/INVALID_REGISTRATION_DATA/, 'Аты-жөніңіз бен телефон нөмірін тексеріңіз. Телефон толық енгізілуі керек.'],
  [/DIRECTOR_TELEGRAM_NOT_VERIFIED|DIRECTOR_REGISTRATION_NOT_COMPLETED|DIRECTOR_TELEGRAM_REQUIRED/, 'Telegram ботта телефон нөміріңізді растаңыз.'],
  [/DIRECTOR_PHONE_ALREADY_REGISTERED|User already registered|already been registered|duplicate key|profiles_phone_key/i, 'Бұл телефон нөмірімен аккаунт бұрын тіркелген.'],
  [/TELEGRAM_BOT_NOT_CONFIGURED|TELEGRAM_BOT_USERNAME_MISMATCH/, 'Telegram бот әлі бапталмаған. Мектеп әкімшілігіне хабарласыңыз.'],
  [/TELEGRAM_API_401/, 'Telegram бот токені жарамсыз. Әкімшіге хабарласыңыз.'],
  [/TELEGRAM_API_400|TELEGRAM_API_403/, 'Telegram ботын растау қызметі дұрыс бапталмаған. Әкімшіге хабарласыңыз.'],
  [/TELEGRAM_RETRY_LATER/, 'Жаңа растау сұрауын аз уақыттан кейін жіберіңіз.'],
  [/FunctionsFetchError|Failed to send a request to the Edge Function/i, 'Telegram растау қызметіне қосылмады. Интернет байланысын тексеріп, қайталап көріңіз.'],
  [/FunctionsHttpError|FunctionsRelayError|Edge Function returned a non-2xx status code/i, 'Telegram тіркеу сервері сұрауды аяқтай алмады. Біраздан соң қайталап көріңіз; қате қайталанса, мектеп әкімшісіне хабарласыңыз.'],
  [/TELEGRAM_SERVICE_UNAVAILABLE|TELEGRAM_API_/, 'Telegram қызметімен байланыс уақытша қолжетімсіз. Кейінірек қайталап көріңіз.'],
  [/Database error saving new user/i, 'Тіркелу болмады. Директор телефонын мектеп алдын ала бекітуі керек.'],
  [/TEACHER_NOT_FOUND/, 'Мұғалім табылмады.'],
  [/FORBIDDEN/, 'Бұл әрекетке рұқсатыңыз жоқ.'],
  [/NOT_FOUND/, 'Мәлімет табылмады.'],
  [/Invalid login credentials/i, 'Телефон нөмірі немесе құпиясөз қате.'],
  [/Database error saving new user/i, 'Тіркелу мүмкін болмады. Деректерді тексеріңіз немесе нөмір бұрын тіркелген.'],
  [/Failed to fetch|NetworkError|network/i, 'Желі байланысы жоқ. Интернетті тексеріңіз.'],
  [/row-level security|permission denied/i, 'Бұл әрекетке рұқсатыңыз жоқ.'],
  [/Password should be at least/i, 'Құпиясөз тым қысқа.'],
];

export function friendlyError(e: unknown): string {
  const msg =
    typeof e === 'string' ? e : e instanceof Error ? e.message : (e as { message?: string })?.message ?? '';
  for (const [re, text] of MAP) if (re.test(msg)) return text;
  return 'Қате пайда болды. Кейінірек қайталап көріңіз.';
}
