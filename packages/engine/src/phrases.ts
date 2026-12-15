import type { Phrase } from '@aiview/protocol';

export type Locale = 'en' | 'pt-BR';
export const LOCALES: readonly Locale[] = ['en', 'pt-BR'];

/** [while it is happening, once it is done]. A single string serves both. */
type Entry = string | readonly [now: string, done: string];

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

const CATALOGS: Record<Locale, Record<string, Entry>> = { en, 'pt-BR': ptBR };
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
  return template.replace(/\{(\w+)\}/g, (_, name: string) => String(phrase.params?.[name] ?? ''));
}

export function formatRiskReason(reason: string, locale: Locale = 'en'): string {
  return formatPhrase({ key: `risk.${reason}` }, locale);
}
