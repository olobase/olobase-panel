/** Settings for well-known providers of language models; picking one fills the form. */
export interface ModelPreset {
  id: string;
  label: string;
  name: string;
  api: 'anthropic' | 'openai';
  base_url: string;
  /** Where to create an API key. */
  keys?: string;
  model: string;
  note?: string;
}

export const MODEL_PRESETS: ModelPreset[] = [
  {
    id: 'anthropic', label: 'Claude (Anthropic)', name: 'Claude', api: 'anthropic', base_url: 'https://api.anthropic.com',
    keys: 'https://platform.claude.com/settings/keys', model: 'claude-opus-5-6',
    note: 'A Claude Pro or Max subscription does not include API use; it is billed separately. claude-sonnet-5-6 costs half as much.',
  },
  {
    id: 'openai', label: 'ChatGPT (OpenAI)', name: 'ChatGPT', api: 'openai', base_url: 'https://api.openai.com/v1',
    keys: 'https://platform.openai.com/api-keys', model: '', note: 'A ChatGPT subscription does not include API use; it is billed separately.',
  },
  {
    id: 'gemini', label: 'Gemini (Google)', name: 'Gemini', api: 'openai', base_url: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keys: 'https://aistudio.google.com/apikey', model: 'gemini-3.8-flash',
    note: 'Has a free tier with low limits. Google’s terms ask for the paid tier when people in the EU, Switzerland or the UK use it through you, and outside these countries it uses free-tier content to improve its products.',
  },
  {
    id: 'qwen', label: 'Qwen (Alibaba Cloud, Singapore)', name: 'Qwen', api: 'openai', base_url: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    keys: 'https://www.alibabacloud.com/help/en/model-studio/get-api-key', model: '',
    note: 'Choose the Singapore region for the key: other regions have other addresses. New users get a free quota for 90 days; turn on “Free Quota Only” there to avoid charges.',
  },
  {
    id: 'openrouter', label: 'OpenRouter', name: 'OpenRouter', api: 'openai', base_url: 'https://openrouter.ai/api/v1',
    keys: 'https://openrouter.ai/keys', model: 'z-ai/glm-5.3:free',
    note: 'Many models with one key. Those ending in “:free” cost nothing: 50 requests a day, 1,000 once you have bought 10 credits. Which ones are free changes; type “:free” in Model after listing them.',
  },
  {
    id: 'gwdg', label: 'GWDG SAIA (German academia)', name: 'GWDG', api: 'openai', base_url: 'https://chat-ai.academiccloud.de/v1',
    model: '', keys: 'https://kisski.gwdg.de/en/leistungen/2-02-llm-service/', note: 'For universities and research institutions, with an Academic ID. Its open models cost nothing; list the models once you have the key.',
  },
  {
    id: 'ollama', label: 'Ollama (your own machine)', name: 'Local model', api: 'openai', base_url: 'http://localhost:11434/v1',
    model: '', note: 'No key, and nothing leaves your machine. If olobase runs in Docker, “localhost” is its container: use the host’s address. Set OLLAMA_CONTEXT_LENGTH to 32768 or more.',
  },
];
