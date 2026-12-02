import { marked } from 'marked'
import DOMPurify from 'dompurify'

declare function acquireVsCodeApi(): { postMessage(message: unknown): void }
const vscode = acquireVsCodeApi()
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
let key = ''
let busy = false
let hasChanges = false
const question = element<HTMLTextAreaElement>('question')
const dialog = element<HTMLDialogElement>('settingsDialog')
const provider = element<HTMLSelectElement>('provider')
const model = element<HTMLInputElement>('model')
const instructions = element<HTMLTextAreaElement>('instructions')
let settings = { provider: 'claude-cli', model: '', instructions: '' }
const send = (type: string, values: object = {}) => vscode.postMessage({ type, key, ...values })

for (const type of ['stop', 'apiKey', 'importInstructions']) {
  element(type).addEventListener('click', () => send(type))
}
element('settings').addEventListener('click', () => {
  provider.value = settings.provider
  model.value = settings.model
  instructions.value = settings.instructions
  element('settingsError').hidden = true
  element('settingsStatus').textContent = ''
  dialog.showModal()
})
element('closeSettings').addEventListener('click', () => dialog.close())
element('clear').addEventListener('click', () => { send('clear'); dialog.close(); question.focus() })
element('settingsForm').addEventListener('submit', (event) => {
  event.preventDefault()
  element<HTMLButtonElement>('saveSettings').disabled = true
  element('settingsError').hidden = true
  send('saveSettings', { provider: provider.value, model: model.value, instructions: instructions.value })
})
element('form').addEventListener('submit', (event) => {
  event.preventDefault()
  if (busy || !hasChanges || !question.value.trim()) return
  send('send', { text: question.value })
  question.value = ''
})
question.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault()
    element<HTMLFormElement>('form').requestSubmit()
  }
})
element('messages').addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null
  const file = target?.closest<HTMLButtonElement>('button[data-path]')
  if (file) send('file', { path: file.dataset.path, line: Number(file.dataset.line) })
  const link = target?.closest<HTMLAnchorElement>('a')
  if (link) { event.preventDefault(); send('link', { href: link.href }) }
})
window.addEventListener('message', ({ data }) => {
  if (data?.type === 'instructionsLoaded') { instructions.value = data.text; return }
  if (data?.type === 'settingsSaved' || data?.type === 'settingsError') {
    element<HTMLButtonElement>('saveSettings').disabled = false
    if (data.type === 'settingsSaved') dialog.close()
    else { element('settingsError').textContent = data.error; element('settingsError').hidden = false }
    return
  }
  if (data?.type !== 'state') return
  const conversation = element('conversation')
  const atBottom = conversation.scrollTop + conversation.clientHeight >= conversation.scrollHeight - 100
  if (key !== data.key) question.value = ''
  key = data.key
  busy = data.busy
  hasChanges = data.files.length > 0
  settings = { provider: data.provider, model: data.model, instructions: data.instructions }
  question.placeholder = hasChanges ? 'Ask about your changes…' : 'Select changes in the PR Lens sidebar first'
  question.title = data.target ?? ''
  element<HTMLButtonElement>('send').disabled = busy || !hasChanges
  element('send').hidden = busy
  element('stop').hidden = !busy
  element('empty').hidden = data.messages.length > 0
  element('empty').textContent = hasChanges ? 'Ask about your changes.' : 'Select changes in the PR Lens sidebar to start chatting.'
  element('status').textContent = data.status
  element('status').hidden = !data.status
  element('settingsStatus').textContent = data.status
  const help = data.fix === 'cli-login' ? '\nOpen a terminal, run claude, and use /login. Then try again.'
    : data.fix === 'cli-missing' ? '\nInstall Claude Code on the machine containing this repository, then log in with claude.'
    : data.fix === 'api-key' ? '\nOpen Chat settings to save an API key or choose Claude CLI.' : ''
  element('error').textContent = data.error ? data.error + help : ''
  element('error').hidden = !data.error
  const messages = element('messages')
  messages.replaceChildren()
  for (const message of data.messages) {
    const section = document.createElement('section')
    section.className = 'message'
    const role = document.createElement('div')
    role.className = 'role'
    role.textContent = message.role === 'user' ? 'You' : 'Assistant'
    const body = document.createElement('div')
    body.className = message.role
    if (message.role === 'user') body.textContent = message.text
    else {
      body.innerHTML = DOMPurify.sanitize(marked.parse(message.text, { async: false }) as string, { FORBID_TAGS: ['img', 'style'], FORBID_ATTR: ['style'] })
      for (const code of body.querySelectorAll('code')) {
        if (code.parentElement?.tagName === 'PRE') continue
        const match = /^(.+?):(\d+)(?:[-–]\d+)?$/.exec(code.textContent?.trim() ?? '')
        if (!match) continue
        const path = match[1].replace(/^\.\//, '')
        if (!data.files.includes(path)) continue
        const button = document.createElement('button')
        button.className = 'location'
        button.textContent = code.textContent
        button.dataset.path = path
        button.dataset.line = match[2]
        code.replaceChildren(button)
      }
    }
    section.append(role, body)
    messages.append(section)
  }
  if (atBottom) conversation.scrollTop = conversation.scrollHeight
})
send('ready')
