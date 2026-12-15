import { Link } from 'react-router-dom';
import { useSeo } from '../lib/seo';

const FAQ = [
  { q: 'Мектепке қабылдауға өтінімді қайдан беремін?', a: <>Ата-ана аккаунтымен кіріп, <Link className="link-gold" to="/cabinet/admission">«Оқушыны мектепке қабылдау»</Link> бөлімін ашыңыз. Аккаунтыңыз болмаса, алдымен <Link className="link-gold" to="/register">тіркеліңіз</Link>.</> },
  { q: 'Қандай құжаттар керек?', a: 'Өтінімде баланың сыныбын таңдағанда қажетті құжаттар тізімі көрсетіледі. Құжаттар электронды түрде тіркеледі, өтінім мәртебесін сол бөлімнен қарайсыз.' },
  { q: 'Өтінімнің мәртебесін қалай тексеремін?', a: 'Ата-ана аккаунтына кіріп, қабылдау өтінімін таңдаңыз. Қаралу барысы мен әкімшіліктің хабарламалары өтінім бетінде көрінеді.' },
  { q: 'Мектептің жаңалықтары мен алдағы шараларын қайдан қараймын?', a: <>Жаңалықтар <Link className="link-gold" to="/news">«Жаңалықтар»</Link> бетінде, ал күндері жарияланған шаралар <Link className="link-gold" to="/events">күнтізбеде</Link> көрсетіледі.</> },
  { q: 'Мұғалімдер мен пәндер туралы ақпаратты қайдан табамын?', a: <>Мектеп туралы бетте <Link className="link-gold" to="/about">мұғалімдердің таныстырылымы мен пәндер</Link> бөлімі бар.</> },
  { q: 'Сұрағым болса, мектепке қалай хабарласамын?', a: <>Телефон: <a className="link-gold" href="tel:+77023962611">+77023962611</a>. Жұмыс уақыты: күн сайын 07:00–21:00. Сондай-ақ <Link className="link-gold" to="/contact">кері байланыс формасын</Link> толтыра аласыз.</> },
];

export default function Faq() {
  useSeo('Жиі қойылатын сұрақтар', 'Ата-аналар мен оқушыларға арналған анықтама.', '/faq');
  return <section className="container page"><header className="page-head"><span className="eyebrow">КӨМЕК</span><h1>Жиі қойылатын сұрақтар</h1><p className="muted">Қабылдау, өтінім мәртебесі және мектеп байланысы туралы қысқа жауаптар.</p></header><div className="stack">{FAQ.map((item) => <details className="card pad faq-item" key={item.q}><summary><b>{item.q}</b></summary><p className="muted">{item.a}</p></details>)}</div></section>;
}
