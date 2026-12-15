import type { Phrase } from '@aiview/protocol';

import { de } from './locales/de';
import { es } from './locales/es';
import { fr } from './locales/fr';
import { zhCN } from './locales/zh-CN';

export type Locale = 'en' | 'pt-BR' | 'es' | 'fr' | 'de' | 'zh-CN';
export const LOCALES: readonly Locale[] = ['en', 'pt-BR', 'es', 'fr', 'de', 'zh-CN'];
/** Each language under its own name, for the place where it is chosen. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  'pt-BR': 'Português',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  'zh-CN': '中文',
};

/** The language to start in, from what the system says it speaks. */
export function localeFor(language: string | undefined): Locale {
  const tag = (language ?? '').toLowerCase();
  if (tag.startsWith('pt')) return 'pt-BR';
  if (tag.startsWith('es')) return 'es';
  if (tag.startsWith('fr')) return 'fr';
  if (tag.startsWith('de')) return 'de';
  if (tag.startsWith('zh')) return 'zh-CN';
  return 'en';
}

/** [while it is happening, once it is done]. A single string serves both. */
export type Entry = string | readonly [now: string, done: string];

const en = {
  'read.file': ['Reading {file}', 'Read {file}'],
  'read.files': ['Reading {count} files', 'Read {count} files'],
  'read.something': ['Reading a file', 'Read a file'],
  'search.for': ['Searching for “{query}”', 'Searched for “{query}”'],
  'search.many': ['Searching the project', 'Ran {count} searches'],
  'search.something': ['Searching the project', 'Searched the project'],
  'edit.file': ['Editing {file}', 'Edited {file}'],
  'edit.something': ['Editing a file', 'Edited a file'],
  'write.file': ['Creating {file}', 'Created {file}'],
  'write.something': ['Creating a file', 'Created a file'],
  'delete.file': ['Deleting {file}', 'Deleted {file}'],
  'delete.something': ['Deleting a file', 'Deleted a file'],
  'run.tests': ['Running the tests', 'Ran the tests'],
  'run.checks': ['Checking the code for mistakes', 'Checked the code for mistakes'],
  'run.install': ['Installing packages', 'Installed packages'],
  'run.build': ['Building the project', 'Built the project'],
  'run.server': ['Starting the app locally', 'Started the app locally'],
  'run.git.push': [
    'Uploading the changes to the shared repository',
    'Uploaded the changes to the shared repository',
  ],
  'run.git.commit': ['Saving a snapshot of the changes', 'Saved a snapshot of the changes'],
  'run.git.inspect': ['Reviewing what changed', 'Reviewed what changed'],
  'run.git.change': ['Reorganizing the change history', 'Reorganized the change history'],
  'run.pr.create': ['Opening a request for review', 'Opened a request for review'],
  'run.deploy': ['Publishing the app', 'Published the app'],
  'run.look': ['Looking around the project', 'Looked around the project'],
  'run.search': ['Searching the project', 'Searched the project'],
  'run.database': ['Working on the database', 'Worked on the database'],
  'run.request': ['Calling a web service', 'Called a web service'],
  'run.docker': ['Working with containers', 'Worked with containers'],
  'run.command': ['Running a command', 'Ran a command'],
  'web.read': ['Reading {site}', 'Read {site}'],
  'web.read.something': ['Reading a web page', 'Read a web page'],
  'web.search': ['Searching the web for “{query}”', 'Searched the web for “{query}”'],
  'web.search.something': ['Searching the web', 'Searched the web'],
  'plan.update': ['Updating the plan', 'Updated the plan'],
  'delegate.task': ['Handing off: {task}', 'Handed off: {task}'],
  'delegate.something': ['Handing work to a helper', 'Handed work to a helper'],
  'ask.you': ['Asking you a question', 'Asked you a question'],
  'mcp.use': ['Using {server}: {tool}', 'Used {server}: {tool}'],
  'tool.use': ['Using {tool}', 'Used {tool}'],
  'say.message': 'Said',
  think: ['Thinking', 'Thought it through'],
  'you.asked': 'You asked',
  'now.idle': 'Waiting for you',
  'now.starting': 'Getting started',
  'now.talking': 'Writing a reply',
  'now.thinking': 'Thinking',
  'now.needs_you': 'Needs your decision',
  'now.stopped.completed': 'Finished',
  'now.stopped.interrupted': 'Stopped by you',
  'now.stopped.error': 'Stopped by an error',
  'now.stopped.budget': 'Stopped: budget reached',
  'now.stopped.unknown': 'Stopped',
  'now.ended.completed': 'Session finished',
  'now.ended.interrupted': 'Session stopped',
  'now.ended.error': 'Session ended with an error',
  'now.ended.budget': 'Session ended: budget reached',
  'now.ended.unknown': 'Session ended',
  'notice.stuck': 'Repeated the same step {count} times with the same result',
  'notice.compacted': 'Summarized earlier work to free up memory',
  'notice.error': 'Something went wrong',
  notice: 'Notice',
  'role.api_route.methods':
    'An address of the app: {route}. Other parts of the app send data here ({methods}) and get an answer back.',
  'role.api_route':
    'An address of the app: {route}. Other parts of the app send data here and get an answer back.',
  'role.api':
    'A piece of the app that receives requests and answers them. People never see it directly.',
  'role.page': 'The page people see when they open {route}.',
  'role.page.plain': 'A page of the app, the part people see and click on.',
  'role.layout':
    'The frame around the pages: what stays the same from one page to the next, like the menu.',
  'role.loading': 'What appears on screen while a page is still loading.',
  'role.error_page': 'What appears on screen when something goes wrong.',
  'role.middleware':
    'A checkpoint that runs before every page opens, for things like checking who is signed in.',
  'role.test': 'Automatic checks. They run the code and confirm it still does what it should.',
  'role.schema':
    'The shape of the database: which kinds of information are stored and how they connect.',
  'role.migration': 'A step-by-step change to the database, so its structure matches the new code.',
  'role.sql': 'Instructions written for the database.',
  'role.readme': 'The front page of the project: what it is and how to use it.',
  'role.manifest': 'The list of what the project needs to run, and the commands it knows.',
  'role.lockfile':
    'The exact version of every package installed. It is written by tools, not by hand.',
  'role.workflow':
    'An automation that runs on GitHub, for example to test the code on every change.',
  'role.docker': 'A recipe for packaging the app so it runs the same on any machine.',
  'role.config':
    'Settings for one of the tools the project uses. It changes how the tool behaves, not what the app does.',
  'role.env': 'Secret settings such as passwords and keys. It should never be shared.',
  'role.styles': 'The look of the app: colors, sizes and spacing.',
  'role.types':
    'Descriptions of the shape of the data, so mistakes are caught before the app runs.',
  'role.hook': 'A reusable piece of behavior ({name}) that screens plug in.',
  'role.component': 'A building block of the screen ({name}), reused wherever it is needed.',
  'role.store': 'Where the app keeps what it needs to remember while it is open.',
  'role.model': 'A description of one kind of thing the app works with, like a user or an order.',
  'role.script': 'A small program that automates a chore, run by hand or by other tools.',
  'role.helper': 'Shared helper code that other files call instead of repeating themselves.',
  'role.entry': 'The starting point: where the program begins when it runs.',
  'role.html': 'A web page, in the language browsers read.',
  'role.docs': 'Written notes for people, not code.',
  'role.data': 'Stored information or settings, not instructions.',
  'role.image': 'An image used by the app.',
  'role.code': 'A {language} file with instructions for the app.',
  'role.file': 'A file in the project.',
  role: 'A file in the project.',
  'fail.expected': 'It should have given {want}, but it gave {got}.',
  'fail.http':
    'The app should have answered {want} ({wantMeans}), but it answered {got} ({gotMeans}).',
  'fail.timeout': 'It took too long and was cut off.',
  'fail.missing': 'It could not find something it needed.',
  'fail.crash': 'The code broke before the check could finish.',
  fail: 'The result was not what the check expected.',
  'http.200': 'all good',
  'http.201': 'created',
  'http.204': 'done, nothing to show',
  'http.301': 'moved elsewhere',
  'http.302': 'sent elsewhere',
  'http.304': 'nothing changed',
  'http.400': 'request refused as wrong',
  'http.401': 'not signed in',
  'http.403': 'not allowed',
  'http.404': 'not found',
  'http.405': 'not accepted this way',
  'http.409': 'clashes with what exists',
  'http.422': 'data refused as invalid',
  'http.429': 'too many requests',
  'http.500': 'the server broke',
  'http.502': 'a server behind it failed',
  'http.503': 'service unavailable',
  http: 'a response code',
  'risk.reads_secrets': 'Reads passwords or secret keys',
  'risk.wipes_outside_workspace': 'Deletes files outside this project',
  'risk.runs_remote_script': 'Downloads a script and runs it',
  'risk.deletes_files': 'Deletes files',
  'risk.force_push': 'Overwrites history in the shared repository',
  'risk.discards_work': 'Throws away unsaved changes',
  'risk.admin_rights': 'Uses administrator rights',
  'risk.changes_permissions': 'Changes who can access files',
  'risk.destroys_data': 'Permanently deletes data',
  'risk.deploys': 'Publishes to the live app',
  'risk.publishes': 'Publishes a package for others to use',
  'risk.raw_disk': 'Writes directly to a disk',
  'risk.pushes_code': 'Sends code to the shared repository',
  'risk.opens_pull_request': 'Posts on GitHub on your behalf',
  'risk.sends_data': 'Sends data to a web service',
  'risk.remote_machine': 'Connects to another machine',
  'risk.sends_message': 'Sends a message to someone',
  'risk.touches_secrets': 'Changes a file that holds secrets',
  'risk.outside_workspace': 'Changes a file outside this project',
  'risk.moves_money': 'Moves money',
  'risk.external_effect': 'Changes something outside this computer',
  'risk.asked_first': 'The agent asked before doing this',
} as const satisfies Record<string, Entry>;

export type PhraseKey = keyof typeof en;

const ptBR: Record<PhraseKey, Entry> = {
  'read.file': ['Lendo {file}', 'Leu {file}'],
  'read.files': ['Lendo {count} arquivos', 'Leu {count} arquivos'],
  'read.something': ['Lendo um arquivo', 'Leu um arquivo'],
  'search.for': ['Procurando por “{query}”', 'Procurou por “{query}”'],
  'search.many': ['Procurando no projeto', 'Fez {count} buscas'],
  'search.something': ['Procurando no projeto', 'Procurou no projeto'],
  'edit.file': ['Editando {file}', 'Editou {file}'],
  'edit.something': ['Editando um arquivo', 'Editou um arquivo'],
  'write.file': ['Criando {file}', 'Criou {file}'],
  'write.something': ['Criando um arquivo', 'Criou um arquivo'],
  'delete.file': ['Apagando {file}', 'Apagou {file}'],
  'delete.something': ['Apagando um arquivo', 'Apagou um arquivo'],
  'run.tests': ['Rodando os testes', 'Rodou os testes'],
  'run.checks': ['Procurando erros no código', 'Procurou erros no código'],
  'run.install': ['Instalando pacotes', 'Instalou pacotes'],
  'run.build': ['Montando o projeto', 'Montou o projeto'],
  'run.server': ['Abrindo o app localmente', 'Abriu o app localmente'],
  'run.git.push': [
    'Enviando as mudanças para o repositório compartilhado',
    'Enviou as mudanças para o repositório compartilhado',
  ],
  'run.git.commit': ['Salvando um registro das mudanças', 'Salvou um registro das mudanças'],
  'run.git.inspect': ['Revisando o que mudou', 'Revisou o que mudou'],
  'run.git.change': [
    'Reorganizando o histórico de mudanças',
    'Reorganizou o histórico de mudanças',
  ],
  'run.pr.create': ['Abrindo um pedido de revisão', 'Abriu um pedido de revisão'],
  'run.deploy': ['Publicando o app', 'Publicou o app'],
  'run.look': ['Olhando o projeto', 'Olhou o projeto'],
  'run.search': ['Procurando no projeto', 'Procurou no projeto'],
  'run.database': ['Mexendo no banco de dados', 'Mexeu no banco de dados'],
  'run.request': ['Chamando um serviço da web', 'Chamou um serviço da web'],
  'run.docker': ['Trabalhando com contêineres', 'Trabalhou com contêineres'],
  'run.command': ['Rodando um comando', 'Rodou um comando'],
  'web.read': ['Lendo {site}', 'Leu {site}'],
  'web.read.something': ['Lendo uma página', 'Leu uma página'],
  'web.search': ['Pesquisando na web por “{query}”', 'Pesquisou na web por “{query}”'],
  'web.search.something': ['Pesquisando na web', 'Pesquisou na web'],
  'plan.update': ['Atualizando o plano', 'Atualizou o plano'],
  'delegate.task': ['Delegando: {task}', 'Delegou: {task}'],
  'delegate.something': ['Passando trabalho para um ajudante', 'Passou trabalho para um ajudante'],
  'ask.you': ['Fazendo uma pergunta a você', 'Fez uma pergunta a você'],
  'mcp.use': ['Usando {server}: {tool}', 'Usou {server}: {tool}'],
  'tool.use': ['Usando {tool}', 'Usou {tool}'],
  'say.message': 'Disse',
  think: ['Pensando', 'Pensou a respeito'],
  'you.asked': 'Você pediu',
  'now.idle': 'Esperando por você',
  'now.starting': 'Começando',
  'now.talking': 'Escrevendo uma resposta',
  'now.thinking': 'Pensando',
  'now.needs_you': 'Precisa da sua decisão',
  'now.stopped.completed': 'Terminou',
  'now.stopped.interrupted': 'Parado por você',
  'now.stopped.error': 'Parou por causa de um erro',
  'now.stopped.budget': 'Parou: limite de gasto atingido',
  'now.stopped.unknown': 'Parou',
  'now.ended.completed': 'Sessão concluída',
  'now.ended.interrupted': 'Sessão interrompida',
  'now.ended.error': 'Sessão encerrada com erro',
  'now.ended.budget': 'Sessão encerrada: limite de gasto atingido',
  'now.ended.unknown': 'Sessão encerrada',
  'notice.stuck': 'Repetiu o mesmo passo {count} vezes com o mesmo resultado',
  'notice.compacted': 'Resumiu o trabalho anterior para liberar memória',
  'notice.error': 'Algo deu errado',
  notice: 'Aviso',
  'role.api_route.methods':
    'Um endereço do app: {route}. Outras partes do app mandam dados para cá ({methods}) e recebem uma resposta.',
  'role.api_route':
    'Um endereço do app: {route}. Outras partes do app mandam dados para cá e recebem uma resposta.',
  'role.api': 'Uma parte do app que recebe pedidos e responde. Ninguém vê ela diretamente.',
  'role.page': 'A página que a pessoa vê quando abre {route}.',
  'role.page.plain': 'Uma página do app, a parte que as pessoas veem e clicam.',
  'role.layout':
    'A moldura das páginas: o que continua igual de uma página para outra, como o menu.',
  'role.loading': 'O que aparece na tela enquanto a página ainda carrega.',
  'role.error_page': 'O que aparece na tela quando algo dá errado.',
  'role.middleware':
    'Uma portaria que roda antes de cada página abrir, para coisas como conferir quem está logado.',
  'role.test':
    'Verificações automáticas. Elas rodam o código e confirmam que ele continua fazendo o que deveria.',
  'role.schema':
    'O formato do banco de dados: que tipos de informação são guardados e como se ligam.',
  'role.migration':
    'Uma mudança passo a passo no banco de dados, para a estrutura dele acompanhar o código novo.',
  'role.sql': 'Instruções escritas para o banco de dados.',
  'role.readme': 'A capa do projeto: o que ele é e como usar.',
  'role.manifest': 'A lista do que o projeto precisa para rodar e dos comandos que ele conhece.',
  'role.lockfile': 'A versão exata de cada pacote instalado. É escrito por ferramentas, não à mão.',
  'role.workflow':
    'Uma automação que roda no GitHub, por exemplo para testar o código a cada mudança.',
  'role.docker': 'Uma receita para empacotar o app e ele rodar igual em qualquer máquina.',
  'role.config':
    'Ajustes de uma das ferramentas do projeto. Muda como a ferramenta se comporta, não o que o app faz.',
  'role.env': 'Configurações secretas, como senhas e chaves. Nunca deve ser compartilhado.',
  'role.styles': 'A aparência do app: cores, tamanhos e espaçamentos.',
  'role.types': 'Descrições do formato dos dados, para pegar erros antes de o app rodar.',
  'role.hook': 'Um comportamento reutilizável ({name}) que as telas encaixam.',
  'role.component': 'Uma peça da tela ({name}), reaproveitada onde for preciso.',
  'role.store': 'Onde o app guarda o que precisa lembrar enquanto está aberto.',
  'role.model':
    'A descrição de um tipo de coisa com que o app trabalha, como um usuário ou um pedido.',
  'role.script':
    'Um programinha que automatiza uma tarefa, rodado à mão ou por outras ferramentas.',
  'role.helper': 'Código de apoio compartilhado, que outros arquivos chamam em vez de se repetir.',
  'role.entry': 'O ponto de partida: onde o programa começa quando roda.',
  'role.html': 'Uma página da web, na linguagem que os navegadores leem.',
  'role.docs': 'Anotações escritas para pessoas, não código.',
  'role.data': 'Informações ou ajustes guardados, não instruções.',
  'role.image': 'Uma imagem usada pelo app.',
  'role.code': 'Um arquivo {language} com instruções para o app.',
  'role.file': 'Um arquivo do projeto.',
  role: 'Um arquivo do projeto.',
  'fail.expected': 'Deveria ter dado {want}, mas deu {got}.',
  'fail.http':
    'O app deveria ter respondido {want} ({wantMeans}), mas respondeu {got} ({gotMeans}).',
  'fail.timeout': 'Demorou demais e foi interrompido.',
  'fail.missing': 'Não encontrou algo de que precisava.',
  'fail.crash': 'O código quebrou antes de a verificação terminar.',
  fail: 'O resultado não foi o que a verificação esperava.',
  'http.200': 'deu certo',
  'http.201': 'criado',
  'http.204': 'feito, sem nada para mostrar',
  'http.301': 'mudou de endereço',
  'http.302': 'mandou para outro lugar',
  'http.304': 'nada mudou',
  'http.400': 'pedido recusado por estar errado',
  'http.401': 'sem login',
  'http.403': 'sem permissão',
  'http.404': 'não encontrado',
  'http.405': 'não aceita esse tipo de pedido',
  'http.409': 'conflita com o que já existe',
  'http.422': 'dados recusados por serem inválidos',
  'http.429': 'pedidos demais',
  'http.500': 'o servidor quebrou',
  'http.502': 'um servidor por trás falhou',
  'http.503': 'serviço fora do ar',
  http: 'um código de resposta',
  'risk.reads_secrets': 'Lê senhas ou chaves secretas',
  'risk.wipes_outside_workspace': 'Apaga arquivos fora deste projeto',
  'risk.runs_remote_script': 'Baixa um script e executa',
  'risk.deletes_files': 'Apaga arquivos',
  'risk.force_push': 'Sobrescreve o histórico do repositório compartilhado',
  'risk.discards_work': 'Descarta mudanças não salvas',
  'risk.admin_rights': 'Usa permissão de administrador',
  'risk.changes_permissions': 'Muda quem pode acessar arquivos',
  'risk.destroys_data': 'Apaga dados permanentemente',
  'risk.deploys': 'Publica no app que está no ar',
  'risk.publishes': 'Publica um pacote para outras pessoas usarem',
  'risk.raw_disk': 'Escreve direto em um disco',
  'risk.pushes_code': 'Envia código para o repositório compartilhado',
  'risk.opens_pull_request': 'Publica no GitHub em seu nome',
  'risk.sends_data': 'Envia dados para um serviço da web',
  'risk.remote_machine': 'Conecta em outra máquina',
  'risk.sends_message': 'Envia uma mensagem para alguém',
  'risk.touches_secrets': 'Altera um arquivo que guarda segredos',
  'risk.outside_workspace': 'Altera um arquivo fora deste projeto',
  'risk.moves_money': 'Movimenta dinheiro',
  'risk.external_effect': 'Altera algo fora deste computador',
  'risk.asked_first': 'O agente pediu permissão antes de fazer isso',
};

const CATALOGS: Record<Locale, Record<string, Entry>> = {
  en,
  'pt-BR': ptBR,
  es,
  fr,
  de,
  'zh-CN': zhCN,
};
export const PHRASE_KEYS = Object.keys(en) as PhraseKey[];

export type Tense = 'now' | 'done';

/**
 * Renders a phrase in a language. Unknown keys fall back to their family
 * (`notice.whatever` → `notice`) and then to the key itself, so a newer
 * connector can never blank out an older UI.
 */
export function formatPhrase(phrase: Phrase, locale: Locale = 'en', tense: Tense = 'done'): string {
  const catalog = CATALOGS[locale] ?? en;
  const family = phrase.key.split('.')[0]!;
  const entry: Entry =
    catalog[phrase.key] ??
    (en as Record<string, Entry>)[phrase.key] ??
    catalog[family] ??
    phrase.key;
  const template = typeof entry === 'string' ? entry : entry[tense === 'now' ? 0 : 1];
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = phrase.params?.[name] ?? '';
    // A parameter may itself be a phrase, written `@key`, so it follows the language too.
    return typeof value === 'string' && value.startsWith('@')
      ? formatPhrase({ key: value.slice(1) }, locale, tense)
      : String(value);
  });
}

export function formatRiskReason(reason: string, locale: Locale = 'en'): string {
  return formatPhrase({ key: `risk.${reason}` }, locale);
}
