-- =====================================================================
-- 165 MEKTEP — CAREER GUIDANCE (мамандық таңдау орталығы)
-- Additive migration: бар кестелерге әсер етпейді.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. КЕСТЕЛЕР
-- ---------------------------------------------------------------------
create table if not exists public.career_categories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9-]{2,40}$'),
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '',
  icon text not null default 'book',
  sort_order int not null default 0
);

create table if not exists public.career_questions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  question text not null check (char_length(question) between 3 and 300),
  sort_order int not null default 0,
  active boolean not null default true
);

create table if not exists public.career_options (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.career_questions(id) on delete cascade,
  text text not null check (char_length(text) between 1 and 300),
  scores jsonb not null default '{}'::jsonb,
  sort_order int not null default 0,
  unique (question_id, sort_order)
);
create index if not exists career_options_question_idx
  on public.career_options(question_id, sort_order);

create table if not exists public.professions (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.career_categories(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  skills text[] not null default '{}'::text[],
  subjects text[] not null default '{}'::text[],
  education text not null default '' check (char_length(education) <= 800),
  universities text[] not null default '{}'::text[],
  workplaces text[] not null default '{}'::text[],
  advantages text not null default '' check (char_length(advantages) <= 800),
  growth text not null default '' check (char_length(growth) <= 800),
  salary_range text not null default '',
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists professions_category_idx on public.professions(category_id, sort_order);

create table if not exists public.universities (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 2 and 200),
  city text not null default '',
  description text not null default '' check (char_length(description) <= 800),
  website text not null default '',
  active boolean not null default true
);

create table if not exists public.career_test_attempts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  scores jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists career_attempts_student_idx
  on public.career_test_attempts(student_id, created_at desc);

create table if not exists public.career_test_answers (
  attempt_id uuid not null references public.career_test_attempts(id) on delete cascade,
  question_id uuid not null references public.career_questions(id) on delete cascade,
  option_id uuid not null references public.career_options(id) on delete cascade,
  primary key (attempt_id, question_id)
);

create table if not exists public.career_recommendations (
  attempt_id uuid not null references public.career_test_attempts(id) on delete cascade,
  profession_id uuid not null references public.professions(id) on delete cascade,
  score int not null default 0,
  rank int not null default 0,
  primary key (attempt_id, profession_id)
);
create index if not exists career_recs_attempt_idx on public.career_recommendations(attempt_id, rank);

create table if not exists public.student_career_profiles (
  student_id uuid primary key references public.profiles(id) on delete cascade,
  goals text not null default '' check (char_length(goals) <= 1000),
  plan text not null default '' check (char_length(plan) <= 2000),
  updated_at timestamptz not null default now()
);

create table if not exists public.saved_professions (
  student_id uuid not null references public.profiles(id) on delete cascade,
  profession_id uuid not null references public.professions(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (student_id, profession_id)
);

-- ---------------------------------------------------------------------
-- 2. БАСТАПҚЫ МАЗМҰН (анықтамалық деректер)
-- ---------------------------------------------------------------------
insert into public.career_categories(code, title, description, icon, sort_order) values
  ('it', 'IT және бағдарламалау', 'Бағдарламалық жасақтама, деректер және цифрлық технологиялар.', 'grid', 10),
  ('medicine', 'Медицина', 'Денсаулық сақтау, емдеу және медициналық көмек.', 'shield', 20),
  ('engineering', 'Инженерия', 'Техника, машиналар және технологиялық жүйелер.', 'settings', 30),
  ('education', 'Білім беру', 'Оқыту, тәрбие және педагогика.', 'cap', 40),
  ('law', 'Құқық', 'Заң, әділет және құқықтық қорғау.', 'file', 50),
  ('business', 'Бизнес және экономика', 'Қаржы, менеджмент және кәсіпкерлік.', 'chart', 60),
  ('design', 'Дизайн және шығармашылық', 'Көркемдік, графика және цифрлық дизайн.', 'palette', 70),
  ('construction', 'Құрылыс және сәулет', 'Ғимараттар, құрылымдар және қала құрылысы.', 'layers', 80),
  ('science', 'Ғылым', 'Зерттеу, табиғат және нақты ғылымдар.', 'spark', 90),
  ('media', 'Журналистика және медиа', 'Ақпарат, контент және коммуникация.', 'news', 100),
  ('agriculture', 'Ауыл шаруашылығы', 'Агрономия, мал шаруашылығы және табиғат ресурстары.', 'globe', 110),
  ('public', 'Мемлекеттік қызмет', 'Мемлекеттік басқару және дипломатия.', 'key', 120)
on conflict (code) do nothing;

insert into public.career_questions(code, question, sort_order) values
  ('subjects', 'Қандай пәндерді ұнатасың?', 10),
  ('activity', 'Қандай іспен айналысқанды жақсы көресің?', 20),
  ('tech', 'Техникаға қызығасың ба?', 30),
  ('creative', 'Шығармашылыққа қызығасың ба?', 40),
  ('people', 'Адамдармен жұмыс істегенді ұнатасың ба?', 50),
  ('skills', 'Қандай қабілеттерің бар?', 60),
  ('future', 'Болашақта қандай салада жұмыс істегің келеді?', 70)
on conflict (code) do nothing;

insert into public.career_options(question_id, text, scores, sort_order)
select q.id, v.txt, v.scores::jsonb, v.ord
from public.career_questions q
join (values
  ('subjects', 'Математика, информатика', '{"it":3,"engineering":2,"science":1}', 0),
  ('subjects', 'Биология, химия', '{"medicine":3,"science":2,"agriculture":1}', 1),
  ('subjects', 'Тарих, тіл және әдебиет', '{"law":2,"media":2,"education":2,"public":2}', 2),
  ('subjects', 'Сурет, дизайн, музыка', '{"design":3,"media":1,"construction":1}', 3),
  ('activity', 'Бағдарлама жазу, есептеу', '{"it":3,"engineering":1,"science":1}', 0),
  ('activity', 'Адамдарға көмектесу', '{"medicine":2,"education":2,"public":1}', 1),
  ('activity', 'Нәрсе жасау, құрастыру', '{"engineering":3,"construction":2,"agriculture":1}', 2),
  ('activity', 'Жоба ұйымдастыру, басқару', '{"business":3,"public":2,"law":1}', 3),
  ('tech', 'Иә, техника қызықтырады', '{"engineering":3,"it":2}', 0),
  ('tech', 'Біраз, бірақ шығармашылық та маңызды', '{"design":2,"construction":1,"it":1}', 1),
  ('tech', 'Жоқ, адамдармен жұмыс жақын', '{"education":2,"medicine":2,"public":1}', 2),
  ('tech', 'Бизнес және қаржы бағыты қызықтырады', '{"business":3,"law":1}', 3),
  ('creative', 'Иә, жаңа идея ойлап табу ұнайды', '{"design":3,"media":2,"business":1}', 0),
  ('creative', 'Жазу және сөйлеу арқылы', '{"media":3,"law":2,"education":1}', 1),
  ('creative', 'Есеп және талдау арқылы', '{"science":2,"business":2,"it":2}', 2),
  ('creative', 'Қолмен жасау және құру', '{"construction":2,"engineering":2,"agriculture":1}', 3),
  ('people', 'Көп адаммен жұмыс істеу', '{"medicine":2,"education":2,"business":2,"public":1}', 0),
  ('people', 'Шағын топта жұмыс істеу', '{"law":1,"media":1,"business":1,"it":1}', 1),
  ('people', 'Жеке жұмыс істеу', '{"it":3,"science":2,"design":1}', 2),
  ('people', 'Адамдарға көмектесу', '{"medicine":3,"education":2,"public":1}', 3),
  ('skills', 'Логика және есептеу', '{"it":3,"science":2,"engineering":1}', 0),
  ('skills', 'Тіл және қарым-қатынас', '{"media":2,"law":2,"education":2,"public":1}', 1),
  ('skills', 'Қол өнері және нақтылық', '{"construction":2,"engineering":2,"medicine":1,"agriculture":1}', 2),
  ('skills', 'Ұйымдастыру және көшбасшылық', '{"business":3,"public":2,"law":1}', 3),
  ('future', 'IT және цифрлық технологиялар', '{"it":3,"engineering":1}', 0),
  ('future', 'Медицина және денсаулық', '{"medicine":3,"science":1}', 1),
  ('future', 'Бизнес және қаржы', '{"business":3,"law":1}', 2),
  ('future', 'Білім және ғылым', '{"education":3,"science":2}', 3),
  ('future', 'Шығармашылық және медиа', '{"design":2,"media":3}', 4),
  ('future', 'Мемлекеттік қызмет және құқық', '{"public":2,"law":3}', 5),
  ('future', 'Құрылыс және ауыл шаруашылығы', '{"construction":2,"agriculture":2,"engineering":1}', 6)
) as v(qcode, txt, scores, ord) on q.code = v.qcode
on conflict (question_id, sort_order) do nothing;

insert into public.professions
  (category_id, title, description, skills, subjects, education, universities, workplaces, advantages, growth, salary_range, sort_order)
select c.id, v.title, v.description, v.skills, v.subjects, v.education, v.universities, v.workplaces, v.advantages, v.growth, v.salary, v.ord
from public.career_categories c
join (values
  ('it', 'Бағдарламашы',
   'Қолданбалар мен жүйелерді жобалайды және жазады. Веб, мобиль және корпоративтік бағдарламаларды әзірлейді.',
   array['Логикалық ойлау','Бағдарламалау','Алгоритмдер','Командада жұмыс'],
   array['Информатика','Математика','Ағылшын тілі'],
   'IT, бағдарламалық инженерия, киберқауіпсіздік бойынша бакалавриат',
   array['ҚБТУ','Назарбаев Университеті','ҚазҰУ'],
   array['IT компаниялар','Банктер','Стартаптар','Мемлекеттік цифрлық қызмет'],
   'Жоғары сұраныс, икемді жұмыс кестесі, халықаралық мүмкіндіктер.',
   'Junior → Middle → Senior → Tech Lead → CTO',
   '350 000 – 1 500 000 ₸', 10),
  ('it', 'Деректер аналитигі',
   'Деректерді жинап, өңдеп, бизнес шешімдер үшін талдау жасайды және визуализациялайды.',
   array['SQL','Статистика','Визуализация','Сыни ойлау'],
   array['Математика','Информатика'],
   'Data Science, статистика, экономика немесе IT бакалавриаты',
   array['ҚБТУ','КИМЭП','Назарбаев Университеті'],
   array['Аналитикалық орталықтар','Банктер','Телеком','E-commerce'],
   'Дерекке негізделген шешім қабылдауға ықпал етеді, салааралық сұраныс бар.',
   'Analyst → Senior Analyst → Data Scientist → Head of Analytics',
   '300 000 – 1 200 000 ₸', 20),
  ('medicine', 'Дәрігер',
   'Науқастарды диагностикалайды, емдейді және алдын алу шараларын жүргізеді.',
   array['Эмпатия','Нақтылық','Медициналық білім','Стреске төзімділік'],
   array['Биология','Химия','Физика'],
   'Медицина мамандығы бойынша бакалавриат және резидентура',
   array['АМУ','ҚазҰМУ','Семей медицина университеті'],
   array['Ауруханалар','Емханалар','Жеке клиникалар','Ғылыми орталықтар'],
   'Қоғамға тікелей пайда әкеледі, тұрақты сұранысқа ие.',
   'Интерн → Дәрігер → Бөлім меңгерушісі → Бас дәрігер',
   '250 000 – 900 000 ₸', 30),
  ('medicine', 'Мейіргер',
   'Науқастарға күтім жасайды, дәрігер тағайындауларын орындайды және медициналық есеп жүргізеді.',
   array['Мұқияттылық','Қарым-қатынас','Жеделдік','Жауапкершілік'],
   array['Биология','Химия'],
   'Мейіргер ісі бойынша колледж немесе бакалавриат',
   array['Медицина колледждері','ҚазҰМУ'],
   array['Ауруханалар','Емханалар','Мектептер','Әлеуметтік мекемелер'],
   'Жұмысқа тез орналасуға болады, адамдарға көмектесу мүмкіндігі.',
   'Мейіргер → Аға мейіргер → Бөлім меңгерушісі',
   '180 000 – 450 000 ₸', 40),
  ('engineering', 'Инженер-механик',
   'Машиналар мен жабдықтарды жобалайды, сынақтан өткізеді және техникалық қызмет көрсетеді.',
   array['Техникалық ойлау','CAD','Физика','Нақтылық'],
   array['Математика','Физика','Информатика'],
   'Машина жасау немесе механика бакалавриаты',
   array['Сәтбаев Университеті','ҚБТУ','ҚазҰТЗУ'],
   array['Өндіріс кәсіпорындары','Мұнай-газ','Көлік','Энергетика'],
   'Нақты техникалық дағдылар, өндірісте тұрақты сұраныс.',
   'Инженер → Аға инженер → Бас инженер → Техникалық директор',
   '250 000 – 800 000 ₸', 50),
  ('engineering', 'Электроинженер',
   'Электр жүйелері мен жабдықтарын жобалайды, орнатады және бақылайды.',
   array['Электротехника','Схемалар','Қауіпсіздік','Талдау'],
   array['Физика','Математика'],
   'Электроэнергетика немесе автоматтандыру бакалавриаты',
   array['Сәтбаев Университеті','ҚазҰТЗУ','ЕҰУ'],
   array['Энергетикалық компаниялар','Құрылыс','Өндіріс','Теміржол'],
   'Инфрақұрылымды дамытуға тікелей қатысады, мамандық тапшы.',
   'Инженер → Жоба жетекшісі → Бас инженер',
   '250 000 – 750 000 ₸', 60),
  ('education', 'Мұғалім',
   'Оқушыларға пән үйретеді, сабақ жоспарлайды және оқу нәтижелерін бағалайды.',
   array['Түсіндіру','Төзімділік','Жоспарлау','Қарым-қатынас'],
   array['Педагогика','Психология','Пән бойынша білім'],
   'Педагогикалық бакалавриат немесе мамандық бойынша білім + педагогикалық қайта даярлау',
   array['ҚазҰПУ','Абай атындағы ҚазҰПУ','ЕҰУ'],
   array['Мектептер','Колледждер','Оқу орталықтары','Онлайн платформалар'],
   'Қоғамға ықпал ету, шығармашылық және тұрақты жұмыс.',
   'Мұғалім → Пән бірлестігі жетекшісі → Директор орынбасары',
   '200 000 – 500 000 ₸', 70),
  ('education', 'Психолог',
   'Адамдардың эмоционалдық жағдайына қолдау көрсетеді, диагностика және кеңес беру жүргізеді.',
   array['Тыңдау','Эмпатия','Этика','Талдау'],
   array['Биология','Психология','Әлеуметтану'],
   'Психология бакалавриаты',
   array['ҚазҰУ','Абай атындағы ҚазҰПУ','ЕҰУ'],
   array['Мектептер','Клиникалар','HR бөлімдері','Жеке практика'],
   'Адамдарға көмектесу, икемді жұмыс форматы.',
   'Психолог → Клиникалық психолог → Жетекші кеңесші',
   '180 000 – 600 000 ₸', 80),
  ('law', 'Заңгер',
   'Құқықтық құжаттарды дайындайды, келісімшарттарды тексереді және мүдделерді қорғайды.',
   array['Құқықтық талдау','Жазу','Келіссөз','Жауапкершілік'],
   array['Құқық негіздері','Тарих','Тіл'],
   'Құқықтану бакалавриаты, кейін магистратура немесе адвокатура',
   array['ҚазҰУ','ЕҰУ','ҚАЗГЮУ'],
   array['Заң фирмалары','Компаниялардың заң бөлімі','Соттар','Мемлекеттік органдар'],
   'Құқықтық мәдениетті арттырады, кәсіби бедел жоғары.',
   'Юрист → Аға юрист → Партнер → Бас директор',
   '250 000 – 1 000 000 ₸', 90),
  ('law', 'Прокурор',
   'Заңдылықты қадағалайды, қылмыстық істерді тергеуге қатысады және мемлекеттік айыптауды қолдайды.',
   array['Заңдылық','Талдау','Шешендік','Әділдік'],
   array['Құқық','Тарих'],
   'Құқықтану бакалавриаты және конкурстық іріктеу',
   array['ҚазҰУ','ҚАЗГЮУ'],
   array['Прокуратура','Сот жүйесі','Құқық қорғау органдары'],
   'Әділеттілікті қамтамасыз етуге тікелей қатысады.',
   'Көмекші → Прокурор → Аға прокурор',
   '300 000 – 800 000 ₸', 100),
  ('business', 'Экономист',
   'Экономикалық процестерді талдайды, болжам жасайды және бюджетті жоспарлайды.',
   array['Аналитика','Excel','Статистика','Болжау'],
   array['Математика','Экономика','География'],
   'Экономика немесе қаржы бакалавриаты',
   array['КИМЭП','ҚазҰУ','Нархоз Университеті'],
   array['Банктер','Мемлекеттік органдар','Компаниялар','Консалтинг'],
   'Бизнес шешімдеріне ықпал етеді, кең мансап жолы бар.',
   'Экономист → Аналитик → Қаржы директоры',
   '250 000 – 900 000 ₸', 110),
  ('business', 'Кәсіпкер / Менеджер',
   'Жобаларды басқарады, команда құрады және бизнес даму стратегиясын анықтайды.',
   array['Көшбасшылық','Жоспарлау','Қаржы','Коммуникация'],
   array['Экономика','Бизнес негіздері','Математика'],
   'Менеджмент немесе бизнес бакалавриаты',
   array['КИМЭП','Нархоз Университеті','ҚазҰУ'],
   array['Компаниялар','Стартаптар','Франшизалар','Өз бизнесі'],
   'Өз идеясын жүзеге асыру, табыс өсу әлеуеті жоғары.',
   'Менеджер → Жоба менеджері → Бизнес иесі',
   '300 000 – 1 500 000 ₸', 120),
  ('design', 'Графикалық дизайнер',
   'Логотип, брендинг, полиграфия және цифрлық визуалдық материалдарды жасайды.',
   array['Композиция','Түс теориясы','Adobe құралдары','Шығармашылық'],
   array['Сурет','Информатика','Әдебиет'],
   'Дизайн бакалавриаты немесе кәсіби курстар',
   array['ҚазҰУ','Алматы дизайн мектебі','ЕҰУ'],
   array['Дизайн студиялары','Жарнама агенттіктері','IT компаниялар','Фриланс'],
   'Шығармашылықты кәсіпке айналдыру, портфолио арқылы өсу.',
   'Дизайнер → Арт-директор → Креативті директор',
   '200 000 – 800 000 ₸', 130),
  ('design', 'UX/UI дизайнер',
   'Цифрлық өнімдердің қолданушыға ыңғайлы интерфейсін жобалайды және тестілейді.',
   array['Зерттеу','Прототиптеу','Figma','Эмпатия'],
   array['Информатика','Психология','Сурет'],
   'UX/UI, дизайн немесе IT бакалавриаты',
   array['ҚБТУ','Назарбаев Университеті','Дизайн мектептері'],
   array['IT компаниялар','Банктер','E-commerce','Фриланс'],
   'Өнім дамуына тікелей ықпал етеді, шалғай жұмыс мүмкіндігі.',
   'UI дизайнер → Product Designer → Lead Designer',
   '250 000 – 1 000 000 ₸', 140),
  ('construction', 'Құрылыс инженері',
   'Ғимараттар мен инфрақұрылым құрылысын жоспарлайды, есептеулер жүргізеді және сапаны бақылайды.',
   array['Техникалық есеп','CAD','Жобалау','Қауіпсіздік'],
   array['Математика','Физика','Геометрия'],
   'Құрылыс инженериясы бакалавриаты',
   array['Сәтбаев Университеті','ҚазҰСӘ','ЕҰУ'],
   array['Құрылыс компаниялары','Мемлекеттік органдар','Девелоперлер'],
   'Ел инфрақұрылымын дамытуға қатысу, тұрақты жобалар.',
   'Инженер → Жоба менеджері → Техникалық директор',
   '250 000 – 850 000 ₸', 150),
  ('construction', 'Сәулетші',
   'Ғимараттардың көркемдік және функционалдық жобасын жасайды.',
   array['Кеңістіктік ойлау','Сурет','CAD','Шығармашылық'],
   array['Сурет','Математика','Геометрия'],
   'Сәулет бакалавриаты',
   array['ҚазҰСӘ','Сәтбаев Университеті'],
   array['Сәулет бюролары','Құрылыс компаниялары','Жеке практика'],
   'Қала келбетін қалыптастыру, шығармашылық және техника үйлесімі.',
   'Сәулетші → Бас сәулетші → Жоба авторы',
   '250 000 – 900 000 ₸', 160),
  ('science', 'Биолог',
   'Тірі организмдерді зерттейді, экологиялық және биотехнологиялық зерттеулер жүргізеді.',
   array['Зерттеу','Бақылау','Талдау','Нақтылық'],
   array['Биология','Химия','Математика'],
   'Биология бакалавриаты, ғылыми магистратура',
   array['ҚазҰУ','ЕҰУ','Назарбаев Университеті'],
   array['Ғылыми институттар','Зертханалар','Экологиялық қызметтер','Университеттер'],
   'Ғылыми жаңалықтар ашу, табиғатты қорғау.',
   'Зертханашы → Ғылыми қызметкер → PhD → Профессор',
   '180 000 – 600 000 ₸', 170),
  ('science', 'Химик',
   'Заттардың қасиеттерін зерттейді, зертханалық талдау және синтез жүргізеді.',
   array['Зертхана жұмысы','Нақтылық','Химиялық талдау','Қауіпсіздік'],
   array['Химия','Физика','Математика'],
   'Химия бакалавриаты',
   array['ҚазҰУ','ЕҰУ','Сәтбаев Университеті'],
   array['Фармацевтика','Мұнай-газ','Тағам өнеркәсібі','Зертханалар'],
   'Өнім сапасын қамтамасыз ету, ғылыми-зерттеу мүмкіндігі.',
   'Химик → Аға химик → Зертхана меңгерушісі',
   '200 000 – 650 000 ₸', 180),
  ('media', 'Журналист',
   'Ақпарат жинайды, тексереді және жаңалықтар мен материалдар дайындайды.',
   array['Жазу','Сұхбат','Факт-чекинг','Жеделдік'],
   array['Тіл','Әдебиет','Тарих'],
   'Журналистика бакалавриаты',
   array['ҚазҰУ','ЕҰУ','Медиа мектептері'],
   array['Телеарналар','Газеттер','Онлайн медиа','PR қызметтері'],
   'Қоғамды ақпараттандыру, ықпал ету мүмкіндігі.',
   'Корреспондент → Редактор → Бас редактор',
   '180 000 – 600 000 ₸', 190),
  ('media', 'Медиа продюсер',
   'Контент өндірісін жоспарлайды, команданы үйлестіреді және жоба бюджетін басқарады.',
   array['Жоба басқару','Креатив','Бюджет','Коммуникация'],
   array['Медиа','Экономика','Тіл'],
   'Медиа, продюсерлеу немесе менеджмент бакалавриаты',
   array['ҚазҰУ','ЕҰУ'],
   array['Медиа компаниялар','Стриминг платформалар','Жарнама агенттіктері'],
   'Шығармашылық жобаларды басқару, кең желі.',
   'Продюсер → Аға продюсер → Контент директоры',
   '250 000 – 900 000 ₸', 200),
  ('agriculture', 'Агроном',
   'Ауыл шаруашылық дақылдарын өсіруді жоспарлайды, топырақ пен өнімділікті бақылайды.',
   array['Биология','Жоспарлау','Талдау','Практикалық дағды'],
   array['Биология','Химия','География'],
   'Агрономия бакалавриаты',
   array['ҚазҰАЗУ','ЕҰУ'],
   array['Агрохолдингтер','Фермер шаруашылықтары','Ғылыми орталықтар'],
   'Азық-түлік қауіпсіздігін қамтамасыз ету, нақты нәтиже.',
   'Агроном → Аға агроном → Шаруашылық директоры',
   '180 000 – 600 000 ₸', 210),
  ('agriculture', 'Ветеринар',
   'Жануарлардың денсаулығын емдейді, аурулардың алдын алады және вакцинация жүргізеді.',
   array['Биология','Эмпатия','Нақтылық','Практикалық дағды'],
   array['Биология','Химия'],
   'Ветеринария бакалавриаты',
   array['ҚазҰАЗУ','Ветеринария институттары'],
   array['Ветеринарлық клиникалар','Фермалар','Мемлекеттік қызмет'],
   'Жануарларға көмектесу, ауылда тұрақты сұраныс.',
   'Ветеринар → Аға ветеринар → Клиника меңгерушісі',
   '180 000 – 550 000 ₸', 220),
  ('public', 'Мемлекеттік қызметші',
   'Мемлекеттік саясатты іске асырады, құжаттар дайындайды және азаматтармен жұмыс істейді.',
   array['Құқық','Талдау','Жазу','Жауапкершілік'],
   array['Тарих','Құқық','Экономика'],
   'Мемлекеттік басқару, құқық немесе экономика бакалавриаты',
   array['Назарбаев Университеті','ҚазҰУ','ЕҰУ'],
   array['Министрліктер','Әкімдіктер','Мемлекеттік агенттіктер'],
   'Қоғамдық маңызы жоғары, тұрақты мансап.',
   'Сарапшы → Бас сарапшы → Бөлім басшысы',
   '200 000 – 700 000 ₸', 230),
  ('public', 'Дипломат',
   'Халықаралық қатынастарды дамытады, келіссөздер жүргізеді және ел мүддесін қорғайды.',
   array['Шет тілдері','Келіссөз','Халықаралық құқық','Коммуникация'],
   array['Шет тілі','Тарих','География'],
   'Халықаралық қатынастар бакалавриаты',
   array['Назарбаев Университеті','ҚазҰУ','ЕҰУ'],
   array['Сыртқы істер министрлігі','Елшіліктер','Халықаралық ұйымдар'],
   'Халықаралық тәжірибе, мәртебелі кәсіп.',
   'Атташе → Өкілетті өкіл → Елші',
   '250 000 – 800 000 ₸', 240)
) as v(cat, title, description, skills, subjects, education, universities, workplaces, advantages, growth, salary, ord)
  on c.code = v.cat
where not exists (select 1 from public.professions p where p.title = v.title);

insert into public.universities(name, city, description, website) values
  ('Назарбаев Университеті', 'Астана', 'Зерттеу университеті, ағылшын тілінде оқыту.', 'nu.edu.kz'),
  ('Қазақ ұлттық университеті (ҚазҰУ)', 'Алматы', 'Көпсалалы ұлттық университет.', 'kaznu.kz'),
  ('Сәтбаев Университеті', 'Алматы', 'Инженерия және техникалық ғылымдар.', 'satbayev.university'),
  ('ҚБТУ', 'Алматы', 'IT және инженерия бағыттары.', 'kbtu.kz'),
  ('Абай атындағы ҚазҰПУ', 'Алматы', 'Педагогикалық білім беру.', 'kaznpu.kz'),
  ('Астана медицина университеті', 'Астана', 'Медициналық білім және резидентура.', 'amu.edu.kz'),
  ('КИМЭП Университеті', 'Алматы', 'Бизнес, экономика және құқық.', 'kimep.kz'),
  ('Еуразия ұлттық университеті', 'Астана', 'Көпсалалы мемлекеттік университет.', 'enu.kz'),
  ('ҚазҰСӘ (Сәулет-құрылыс)', 'Алматы', 'Сәулет және құрылыс инженериясы.', 'kazgasa.kz'),
  ('ҚазҰАЗУ', 'Алматы', 'Аграрлық және ветеринариялық білім.', 'kaznau.kz')
on conflict (name) do nothing;

-- ---------------------------------------------------------------------
-- 3. RLS
-- ---------------------------------------------------------------------
alter table public.career_categories enable row level security;
alter table public.career_questions enable row level security;
alter table public.career_options enable row level security;
alter table public.professions enable row level security;
alter table public.universities enable row level security;
alter table public.career_test_attempts enable row level security;
alter table public.career_test_answers enable row level security;
alter table public.career_recommendations enable row level security;
alter table public.student_career_profiles enable row level security;
alter table public.saved_professions enable row level security;

drop policy if exists career_categories_select on public.career_categories;
create policy career_categories_select on public.career_categories
  for select to authenticated using (public.is_active());

drop policy if exists career_questions_select on public.career_questions;
create policy career_questions_select on public.career_questions
  for select to authenticated using (public.is_active() and active);

drop policy if exists career_options_select on public.career_options;
create policy career_options_select on public.career_options
  for select to authenticated using (public.is_active());

drop policy if exists professions_select on public.professions;
create policy professions_select on public.professions
  for select to authenticated using (public.is_active() and active);

drop policy if exists universities_select on public.universities;
create policy universities_select on public.universities
  for select to authenticated using (public.is_active());

drop policy if exists career_attempts_select on public.career_test_attempts;
create policy career_attempts_select on public.career_test_attempts
  for select to authenticated
  using (
    student_id = auth.uid()
    or public.is_parent_of(student_id)
    or public.is_director()
    or public.teacher_admin_has('view')
    or (public.is_teacher() and public.teacher_has_student(student_id))
  );

drop policy if exists career_answers_select on public.career_test_answers;
create policy career_answers_select on public.career_test_answers
  for select to authenticated
  using (exists (select 1 from public.career_test_attempts a where a.id = attempt_id));

drop policy if exists career_recs_select on public.career_recommendations;
create policy career_recs_select on public.career_recommendations
  for select to authenticated
  using (exists (select 1 from public.career_test_attempts a where a.id = attempt_id));

drop policy if exists career_profiles_select on public.student_career_profiles;
create policy career_profiles_select on public.student_career_profiles
  for select to authenticated
  using (
    student_id = auth.uid()
    or public.is_parent_of(student_id)
    or public.is_director()
    or public.teacher_admin_has('view')
    or (public.is_teacher() and public.teacher_has_student(student_id))
  );

drop policy if exists saved_professions_select on public.saved_professions;
create policy saved_professions_select on public.saved_professions
  for select to authenticated using (student_id = auth.uid());

revoke insert, update, delete on public.career_categories from authenticated, anon;
revoke insert, update, delete on public.career_questions from authenticated, anon;
revoke insert, update, delete on public.career_options from authenticated, anon;
revoke insert, update, delete on public.professions from authenticated, anon;
revoke insert, update, delete on public.universities from authenticated, anon;
revoke insert, update, delete on public.career_test_attempts from authenticated, anon;
revoke insert, update, delete on public.career_test_answers from authenticated, anon;
revoke insert, update, delete on public.career_recommendations from authenticated, anon;
revoke insert, update, delete on public.student_career_profiles from authenticated, anon;
revoke insert, update, delete on public.saved_professions from authenticated, anon;

grant select on public.career_categories to authenticated;
grant select on public.career_questions to authenticated;
grant select on public.career_options to authenticated;
grant select on public.professions to authenticated;
grant select on public.universities to authenticated;
grant select on public.career_test_attempts to authenticated;
grant select on public.career_test_answers to authenticated;
grant select on public.career_recommendations to authenticated;
grant select on public.student_career_profiles to authenticated;
grant select on public.saved_professions to authenticated;

-- ---------------------------------------------------------------------
-- 4. RPC
-- ---------------------------------------------------------------------
create or replace function public.career_test() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_active() then raise exception 'FORBIDDEN'; end if;
  return jsonb_build_object(
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('code', c.code, 'title', c.title, 'description', c.description)
                       order by c.sort_order)
      from public.career_categories c
    ), '[]'::jsonb),
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'code', q.code, 'question', q.question, 'sort_order', q.sort_order,
        'options', coalesce((
          select jsonb_agg(jsonb_build_object('id', o.id, 'text', o.text, 'sort_order', o.sort_order)
                           order by o.sort_order)
          from public.career_options o where o.question_id = q.id
        ), '[]'::jsonb)
      ) order by q.sort_order)
      from public.career_questions q where q.active
    ), '[]'::jsonb)
  );
end $$;

create or replace function public._career_attempt_json(p_attempt uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_attempt public.career_test_attempts;
begin
  select * into v_attempt from public.career_test_attempts where id = p_attempt;
  if not found then return null; end if;
  return jsonb_build_object(
    'id', v_attempt.id,
    'created_at', v_attempt.created_at,
    'scores', v_attempt.scores,
    'top', coalesce((
      select jsonb_agg(jsonb_build_object('code', x.code, 'title', x.title, 'score', x.score)
                       order by x.score desc)
      from (
        select c.code, c.title, coalesce((v_attempt.scores->>c.code)::int, 0) score
        from public.career_categories c
        where v_attempt.scores ? c.code
        order by coalesce((v_attempt.scores->>c.code)::int, 0) desc
        limit 4
      ) x
    ), '[]'::jsonb),
    'recommendations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'title', p.title, 'description', p.description,
        'category_code', c.code, 'category_title', c.title,
        'score', r.score, 'rank', r.rank
      ) order by r.rank)
      from public.career_recommendations r
      join public.professions p on p.id = r.profession_id
      join public.career_categories c on c.id = p.category_id
      where r.attempt_id = p_attempt
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.career_submit(p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_attempt uuid;
  v_scores jsonb := '{}'::jsonb;
  v_row record;
  v_scores_opt jsonb;
  v_key text;
  v_val text;
  v_top_names text[];
begin
  if not public.is_active() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'student') then
    raise exception 'FORBIDDEN';
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then raise exception 'INVALID_ANSWERS'; end if;
  if (select count(*) from public.career_questions where active) <>
     (select count(*) from jsonb_object_keys(p_answers)) then
    raise exception 'INCOMPLETE';
  end if;

  insert into public.career_test_attempts(student_id) values (auth.uid()) returning id into v_attempt;

  for v_row in
    select a.key::uuid qid, a.value::uuid oid
    from jsonb_each_text(p_answers) a
  loop
    select scores into v_scores_opt
      from public.career_options o
      join public.career_questions q on q.id = o.question_id
     where o.id = v_row.oid and o.question_id = v_row.qid and q.active;
    if v_scores_opt is null then raise exception 'INVALID_ANSWER'; end if;
    insert into public.career_test_answers(attempt_id, question_id, option_id)
    values (v_attempt, v_row.qid, v_row.oid);
    for v_key, v_val in select * from jsonb_each_text(v_scores_opt) loop
      v_scores := jsonb_set(v_scores, array[v_key],
        to_jsonb(coalesce((v_scores->>v_key)::int, 0) + v_val::int), true);
    end loop;
  end loop;

  update public.career_test_attempts set scores = v_scores where id = v_attempt;

  select array_agg(code order by score desc) into v_top_names
  from (
    select c.code, coalesce((v_scores->>c.code)::int, 0) score
    from public.career_categories c
    where v_scores ? c.code
    order by score desc
    limit 3
  ) t;

  insert into public.career_recommendations(attempt_id, profession_id, score, rank)
  select v_attempt, p.id, coalesce((v_scores->>c.code)::int, 0),
         row_number() over (order by coalesce((v_scores->>c.code)::int, 0) desc, p.sort_order)
  from public.professions p
  join public.career_categories c on c.id = p.category_id
  where p.active and c.code = any(v_top_names);

  insert into public.notifications(user_id, title, body, kind, link)
  values (auth.uid(), 'Карьера тесті нәтижесі дайын', 'Ұсынылған мамандықтармен танысыңыз', 'system', '/cabinet/career');

  return public._career_attempt_json(v_attempt);
end $$;

create or replace function public.career_my() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_latest uuid;
begin
  if not public.is_active() then raise exception 'FORBIDDEN'; end if;
  select id into v_latest from public.career_test_attempts
   where student_id = auth.uid() order by created_at desc limit 1;
  return jsonb_build_object(
    'profile', coalesce((
      select jsonb_build_object('goals', goals, 'plan', plan, 'updated_at', updated_at)
      from public.student_career_profiles where student_id = auth.uid()
    ), jsonb_build_object('goals', '', 'plan', '', 'updated_at', null)),
    'latest', case when v_latest is null then null else public._career_attempt_json(v_latest) end,
    'attempts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'created_at', a.created_at,
        'top', coalesce((
          select jsonb_agg(jsonb_build_object('code', x.code, 'title', x.title, 'score', x.score)
                           order by x.score desc)
          from (
            select c.code, c.title, coalesce((a.scores->>c.code)::int, 0) score
            from public.career_categories c where a.scores ? c.code
            order by coalesce((a.scores->>c.code)::int, 0) desc limit 3
          ) x
        ), '[]'::jsonb)
      ) order by a.created_at desc)
      from public.career_test_attempts a where a.student_id = auth.uid()
    ), '[]'::jsonb),
    'saved', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'title', p.title, 'description', p.description,
        'category_title', c.title, 'category_code', c.code, 'saved_at', s.created_at
      ) order by s.created_at desc)
      from public.saved_professions s
      join public.professions p on p.id = s.profession_id
      join public.career_categories c on c.id = p.category_id
      where s.student_id = auth.uid()
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.career_professions(p_category text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_cat text := nullif(btrim(coalesce(p_category, '')), '');
begin
  if not public.is_active() then raise exception 'FORBIDDEN'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'title', p.title, 'description', p.description,
      'category_code', c.code, 'category_title', c.title,
      'salary_range', p.salary_range,
      'saved', exists (select 1 from public.saved_professions s
                       where s.profession_id = p.id and s.student_id = auth.uid())
    ) order by c.sort_order, p.sort_order)
    from public.professions p
    join public.career_categories c on c.id = p.category_id
    where p.active and (v_cat is null or c.code = v_cat)
  ), '[]'::jsonb);
end $$;

create or replace function public.career_profession(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_p public.professions;
begin
  if not public.is_active() then raise exception 'FORBIDDEN'; end if;
  select * into v_p from public.professions where id = p_id and active;
  if not found then raise exception 'NOT_FOUND'; end if;
  return jsonb_build_object(
    'id', v_p.id, 'title', v_p.title, 'description', v_p.description,
    'category_code', (select code from public.career_categories where id = v_p.category_id),
    'category_title', (select title from public.career_categories where id = v_p.category_id),
    'skills', to_jsonb(v_p.skills), 'subjects', to_jsonb(v_p.subjects),
    'education', v_p.education, 'universities', to_jsonb(v_p.universities),
    'workplaces', to_jsonb(v_p.workplaces), 'advantages', v_p.advantages,
    'growth', v_p.growth, 'salary_range', v_p.salary_range,
    'saved', exists (select 1 from public.saved_professions s
                     where s.profession_id = v_p.id and s.student_id = auth.uid())
  );
end $$;

create or replace function public.career_toggle_saved(p_profession uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_active() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'student') then
    raise exception 'FORBIDDEN';
  end if;
  if not exists (select 1 from public.professions where id = p_profession and active) then
    raise exception 'NOT_FOUND';
  end if;
  if exists (select 1 from public.saved_professions
             where student_id = auth.uid() and profession_id = p_profession) then
    delete from public.saved_professions where student_id = auth.uid() and profession_id = p_profession;
    return false;
  end if;
  insert into public.saved_professions(student_id, profession_id) values (auth.uid(), p_profession);
  return true;
end $$;

create or replace function public.career_profile_save(p_goals text, p_plan text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_active() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'student') then
    raise exception 'FORBIDDEN';
  end if;
  if char_length(coalesce(p_goals, '')) > 1000 or char_length(coalesce(p_plan, '')) > 2000 then
    raise exception 'TOO_LONG';
  end if;
  insert into public.student_career_profiles(student_id, goals, plan, updated_at)
  values (auth.uid(), coalesce(p_goals, ''), coalesce(p_plan, ''), now())
  on conflict (student_id) do update set goals = excluded.goals, plan = excluded.plan, updated_at = now();
end $$;

create or replace function public.career_universities() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_active() then raise exception 'FORBIDDEN'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'city', u.city,
                                        'description', u.description, 'website', u.website)
                     order by u.city, u.name)
    from public.universities u where u.active
  ), '[]'::jsonb);
end $$;

create or replace function public.career_teacher_students() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_active() then raise exception 'FORBIDDEN'; end if;
  if not (public.is_teacher() or public.teacher_admin_has('view')) then raise exception 'FORBIDDEN'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'student_id', x.id, 'first_name', x.first_name, 'last_name', x.last_name,
      'class_name', x.class_name, 'attempt_id', x.attempt_id, 'created_at', x.created_at,
      'top', x.top
    ) order by x.last_name, x.first_name)
    from (
      select p.id, p.first_name, p.last_name,
             public.student_class(p.id) class_name,
             a.id attempt_id, a.created_at,
             coalesce((
               select jsonb_agg(jsonb_build_object('code', c.code, 'title', c.title, 'score', s.sc)
                                order by s.sc desc)
               from (
                 select c2.code, c2.title, coalesce((a.scores->>c2.code)::int, 0) sc
                 from public.career_categories c2 where a.scores ? c2.code
                 order by sc desc limit 2
               ) s
               join public.career_categories c on c.code = s.code
             ), '[]'::jsonb) top
      from public.profiles p
      join lateral (
        select * from public.career_test_attempts ca
        where ca.student_id = p.id order by ca.created_at desc limit 1
      ) a on true
      where p.role = 'student' and not p.is_blocked
        and (public.teacher_admin_has('view') or public.teacher_has_student(p.id))
    ) x
  ), '[]'::jsonb);
end $$;

create or replace function public.career_child(p_student uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_latest uuid;
begin
  if not public.is_active() then raise exception 'FORBIDDEN'; end if;
  if not (public.is_parent_of(p_student) or public.is_director() or public.teacher_admin_has('view')) then
    raise exception 'FORBIDDEN';
  end if;
  select id into v_latest from public.career_test_attempts
   where student_id = p_student order by created_at desc limit 1;
  return jsonb_build_object(
    'profile', coalesce((
      select jsonb_build_object('goals', goals, 'plan', plan, 'updated_at', updated_at)
      from public.student_career_profiles where student_id = p_student
    ), jsonb_build_object('goals', '', 'plan', '', 'updated_at', null)),
    'latest', case when v_latest is null then null else public._career_attempt_json(v_latest) end,
    'saved', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'description', p.description,
                                          'category_title', c.title) order by s.created_at desc)
      from public.saved_professions s
      join public.professions p on p.id = s.profession_id
      join public.career_categories c on c.id = p.category_id
      where s.student_id = p_student
    ), '[]'::jsonb)
  );
end $$;

-- ---------------------------------------------------------------------
-- 5. GRANTS + REALTIME
-- ---------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'career_test()','_career_attempt_json(uuid)','career_submit(jsonb)','career_my()',
    'career_professions(text)','career_profession(uuid)','career_toggle_saved(uuid)',
    'career_profile_save(text,text)','career_universities()','career_teacher_students()',
    'career_child(uuid)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'career_test_attempts') then
      alter publication supabase_realtime add table public.career_test_attempts;
    end if;
  end if;
end $$;
