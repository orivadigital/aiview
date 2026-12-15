import type { Narration } from '@aiview/protocol';
import type { NarrationRequest, Narrator } from './narrator';

type Told = Record<'en' | 'pt-BR', Narration>;

const say = (en: Narration, pt: Narration): Told => ({ en, 'pt-BR': pt });
const thought = (en: string, pt: string): Told =>
  say({ summary: en, notes: [] }, { summary: pt, notes: [] });

/** Code explanations, by file and by whether it was created or changed. */
const CODE: Record<string, Told> = {
  'route.ts:created': say(
    {
      summary:
        'When someone signs up for the newsletter, the form sends their email here. This code receives it and stores it in the database.',
      notes: [
        { lines: [4, 5], text: 'Waits for a request to arrive and takes the email out of it.' },
        { lines: [7, 7], text: 'Stores the email in the list of subscribers.' },
        { lines: [9, 9], text: 'Answers that everything went well.' },
      ],
    },
    {
      summary:
        'Quando alguém se inscreve na newsletter, o formulário manda o e-mail para cá. Este código recebe o e-mail e guarda no banco de dados.',
      notes: [
        { lines: [4, 5], text: 'Espera um pedido chegar e tira o e-mail de dentro dele.' },
        { lines: [7, 7], text: 'Guarda o e-mail na lista de inscritos.' },
        { lines: [9, 9], text: 'Responde que deu tudo certo.' },
      ],
    },
  ),
  'route.ts:changed': say(
    {
      summary:
        'The code now checks that what arrived really looks like an email before storing it. If it does not, the request is refused.',
      notes: [
        {
          lines: [3, 5],
          text: 'If the text is not shaped like name@site.com, it answers "Invalid email" and stops here.',
        },
        { lines: [7, 7], text: 'Only emails that passed the check get stored.' },
      ],
    },
    {
      summary:
        'Agora o código confere se o que chegou parece mesmo um e-mail antes de guardar. Se não parecer, o pedido é recusado.',
      notes: [
        {
          lines: [3, 5],
          text: 'Se o texto não tiver o formato nome@site.com, responde "e-mail inválido" e para por aqui.',
        },
        { lines: [7, 7], text: 'Só os e-mails que passaram na conferência são guardados.' },
      ],
    },
  ),
  'NewsletterForm.tsx:created': say(
    {
      summary:
        'The signup form people see on the page: a field for the email and a button. When sent, it passes the email to the app and swaps the form for a thank-you.',
      notes: [
        { lines: [5, 6], text: 'Remembers what was typed and whether it was already sent.' },
        { lines: [8, 15], text: 'On Subscribe, sends the email to /api/newsletter.' },
        { lines: [17, 17], text: 'After sending, shows the thank-you instead of the form.' },
        { lines: [19, 30], text: 'What appears on screen: the email field and the button.' },
      ],
    },
    {
      summary:
        'É o formulário de inscrição que a pessoa vê na página: um campo para o e-mail e um botão. Ao enviar, ele passa o e-mail para o app e troca o formulário por um agradecimento.',
      notes: [
        { lines: [5, 6], text: 'Lembra o que foi digitado e se já foi enviado.' },
        { lines: [8, 15], text: 'Ao clicar em Subscribe, envia o e-mail para /api/newsletter.' },
        {
          lines: [17, 17],
          text: 'Depois de enviar, mostra o agradecimento no lugar do formulário.',
        },
        { lines: [19, 30], text: 'O que aparece na tela: o campo de e-mail e o botão.' },
      ],
    },
  ),
  'page.tsx:changed': say(
    {
      summary: 'The homepage now shows the signup form right below the featured products.',
      notes: [{ lines: [2, 2], text: 'This line places the form on the page.' }],
    },
    {
      summary:
        'A página inicial agora mostra o formulário de inscrição logo abaixo dos produtos em destaque.',
      notes: [{ lines: [2, 2], text: 'Esta linha coloca o formulário na página.' }],
    },
  ),
  'schema.prisma:changed': say(
    {
      summary:
        'Adds a new table to the database for subscribers. Each one has a number, an email that cannot repeat, and the date they joined.',
      notes: [
        { lines: [5, 5], text: 'A number given automatically to each subscriber.' },
        { lines: [6, 6], text: 'The email. "unique" means the same one cannot be stored twice.' },
        { lines: [7, 7], text: 'The date and time they signed up, filled in automatically.' },
      ],
    },
    {
      summary:
        'Cria uma tabela nova no banco de dados para os inscritos. Cada um tem um número, um e-mail que não pode se repetir e a data em que entrou.',
      notes: [
        { lines: [5, 5], text: 'Um número dado automaticamente a cada inscrito.' },
        {
          lines: [6, 6],
          text: 'O e-mail. "unique" quer dizer que o mesmo não pode ser guardado duas vezes.',
        },
        { lines: [7, 7], text: 'A data e a hora da inscrição, preenchidas sozinhas.' },
      ],
    },
  ),
  'report.md:created': say(
    {
      summary:
        'The report you asked for: what each of the three providers costs for 10,000 subscribers, and which is cheapest.',
      notes: [],
    },
    {
      summary:
        'O relatório que você pediu: quanto cada um dos três provedores cobra para 10.000 inscritos e qual sai mais barato.',
      notes: [],
    },
  ),
};

const TESTS: Record<string, { en: string; pt: string; whyEn?: string; whyPt?: string }> = {
  'saves a new subscriber': {
    en: 'Sends a valid email and checks that it was stored.',
    pt: 'Envia um e-mail válido e confere se ele foi guardado.',
  },
  'answers with ok': {
    en: 'Checks that the app answers that it worked.',
    pt: 'Confere se o app responde que deu certo.',
  },
  'rejects an invalid email address': {
    en: 'Sends text that is not an email and expects the app to refuse it.',
    pt: 'Envia um texto que não é e-mail e espera que o app recuse.',
    whyEn:
      'The app accepted "not-an-email" as if it were fine. Nothing checks the shape of the email before storing it.',
    whyPt:
      'O app aceitou "not-an-email" como se estivesse certo. Nada confere o formato do e-mail antes de guardar.',
  },
  'does not save the same email twice': {
    en: 'Sends the same email twice and checks it was stored only once.',
    pt: 'Envia o mesmo e-mail duas vezes e confere que só foi guardado uma.',
  },
};

const THOUGHTS: Array<[starts: string, told: Told]> = [
  [
    'The homepage is a Next.js page',
    thought(
      'To add the signup I need three things: the form people see, a place in the app that receives the email, and a table to store it. First I will look at how the project is organized.',
      'Para colocar a inscrição preciso de três coisas: o formulário que a pessoa vê, um lugar no app que recebe o e-mail e uma tabela para guardar. Antes vou olhar como o projeto está organizado.',
    ),
  ],
  [
    'The API accepts',
    thought(
      'Found the problem: the app accepts anything as an email. I forgot to check the address before storing it.',
      'Achei o problema: o app aceita qualquer coisa como e-mail. Esqueci de conferir o endereço antes de guardar.',
    ),
  ],
  [
    'Two of the three charge',
    thought(
      'Two of them charge by number of subscribers and one by emails sent. To compare fairly I will assume four emails a month.',
      'Dois cobram pelo número de inscritos e um pelos e-mails enviados. Para comparar de forma justa vou supor quatro e-mails por mês.',
    ),
  ],
  [
    'That folder is outside the project',
    thought(
      'That folder is not part of this project, so I will leave it alone and only remove the unused images inside the project.',
      'Essa pasta não faz parte deste projeto, então vou deixar como está e só remover as imagens sem uso de dentro do projeto.',
    ),
  ],
];

/**
 * Stands in for a real narrator in the demo: it knows the demo's own files,
 * tests and thoughts by heart, and answers after a short pause the way a
 * model would. It makes no network calls. With `unasked` off it explains only
 * when asked, the way a real narrator does for small things.
 */
export function demoNarrator(delayMs = 600, unasked = true): Narrator {
  const tell = (request: NarrationRequest): Narration | undefined => {
    const language = request.locale === 'pt-BR' ? 'pt-BR' : 'en';
    switch (request.kind) {
      case 'code': {
        const name = request.file.slice(request.file.lastIndexOf('/') + 1);
        return CODE[`${name}:${request.action}`]?.[language];
      }
      case 'thought':
        return THOUGHTS.find(([starts]) => request.text.startsWith(starts))?.[1][language];
      case 'tests': {
        const notes = request.cases.flatMap((test) => {
          const told = TESTS[test.name];
          if (!told) return [];
          const pt = language === 'pt-BR';
          const why = test.status === 'fail' ? (pt ? told.whyPt : told.whyEn) : undefined;
          return [{ test: test.name, text: pt ? told.pt : told.en, why }];
        });
        if (notes.length === 0) return undefined;
        return {
          summary:
            language === 'pt-BR'
              ? 'O agente simulou quatro situações de inscrição na newsletter e conferiu a resposta do app em cada uma.'
              : 'The agent acted out four newsletter signup situations and checked how the app answered each one.',
          notes,
        };
      }
    }
  };
  return {
    id: 'demo',
    explain: (request) =>
      new Promise((resolve) => setTimeout(() => resolve(tell(request)), delayMs)),
    ...(unasked ? {} : { wants: () => false }),
  };
}
