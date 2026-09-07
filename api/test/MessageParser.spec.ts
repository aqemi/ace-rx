import { describe, it, expect } from 'vitest';
import { MessageParser } from '../src/chat/MessageParser';
import { testConfig } from './helpers';

const parser = (configure?: (config: Record<string, any>) => void) => new MessageParser(testConfig(configure));

describe('MessageParser', () => {
	describe('normalize', () => {
		// Ported from chat.class.php: trim($text, "\n") strips newlines only, so
		// surrounding spaces are part of what the user wrote.
		it.each([
			['keeps surrounding spaces', '  padded  ', '  padded  '],
			['keeps interior spacing', 'a    b', 'a    b'],
			['strips leading and trailing newlines', '\n\nhi\n\n', 'hi'],
			['normalises CRLF', 'a\r\nb', 'a\nb'],
			['collapses runs of blank lines into one', 'a\n\n\n\nb', 'a\nb'],
			['leaves a single newline alone', 'a\nb', 'a\nb'],
			['leaves ordinary text untouched', 'hello', 'hello'],
		])('%s', (_label, input, expected) => {
			expect(parser().normalize(input)).toBe(expected);
		});

		it('truncates past the configured limit rather than refusing', () => {
			const subject = parser((config) => {
				config.chat.message.maxLength = 10;
			});

			expect(subject.normalize('x'.repeat(50))).toBe('x'.repeat(10));
		});

		it('truncates by code point, so an emoji is never cut in half', () => {
			const subject = parser((config) => {
				config.chat.message.maxLength = 2;
			});

			// Sliced as a string this would split a surrogate pair and yield U+FFFD.
			expect(subject.normalize('👍👍👍')).toBe('👍👍');
		});

		it('leaves text at exactly the limit alone', () => {
			const subject = parser((config) => {
				config.chat.message.maxLength = 4;
			});

			expect(subject.normalize('abcd')).toBe('abcd');
		});
	});

	describe('isBlank', () => {
		it.each([
			['empty', ''],
			['spaces', '   '],
			['newlines', '\n\n'],
			['a tab', '\t'],
			// Invisible but not empty, so a plain `=== ''` check lets these through.
			['a zero-width space', '​'],
			['a zero-width non-joiner', '‌'],
			['a zero-width joiner', '‍'],
			['a non-breaking space', ' '],
			['a byte order mark', '﻿'],
			['mixed invisibles', ' ​ ‍﻿ '],
		])('treats %s as blank', (_label, text) => {
			expect(parser().isBlank(text)).toBe(true);
		});

		it.each([
			['ordinary text', 'hi'],
			['a single character', 'x'],
			['text padded with invisibles', '​hi​'],
			['an emoji', '👍'],
		])('treats %s as not blank', (_label, text) => {
			expect(parser().isBlank(text)).toBe(false);
		});
	});
});
