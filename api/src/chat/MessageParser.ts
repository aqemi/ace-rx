import type { Config } from '../Config';

const BLANK = /[\s\u00A0\u200B-\u200D\uFEFF]+/gu;

export class MessageParser {
	public constructor(private readonly config: Config) {}

	public normalize(text: string): string {
		const collapsed = text.replace(/\r\n/g, '\n').replace(/\n{2,}/g, '\n');
		const trimmed = collapsed.replace(/^\n+|\n+$/g, '');

		return [...trimmed].slice(0, this.config.chat.message.maxLength).join('');
	}

	public isBlank(text: string): boolean {
		return text.replace(BLANK, '') === '';
	}
}
