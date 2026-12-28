import TelegramBot from 'node-telegram-bot-api';
import User from '../models/User.js';
import Module from '../models/Module.js';
import Call from '../models/Call.js';
import { callingBlockedReason, languageBlockedReason, placeCall } from './callService.js';
import { formatPhoneNumber } from '../utils/phoneUtils.js';
import logger from '../utils/logger.js';

let bot;
const userStates = {};

const mainMenuKeyboard = {
    keyboard: [
        [{ text: 'MODULES' }, { text: 'ACCOUNT' }],
        [{ text: 'HELP' }]
    ],
    resize_keyboard: true,
    persistent: true
};

const sendMainMenu = (chatId, text = 'SYSTEM: MAIN MENU') => {
    if (bot) bot.sendMessage(chatId, text, { reply_markup: mainMenuKeyboard });
};

export const initTelegramBot = () => {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token) {
        logger.warn('TELEGRAM_BOT_TOKEN not found in environment, bot will not start');
        return;
    }

    bot = new TelegramBot(token, { polling: true });
    // A failed reply, such as to someone who blocked the bot, must not stop the server.
    for (const method of ['sendMessage', 'editMessageText', 'answerCallbackQuery', 'setMyCommands']) {
        const send = bot[method].bind(bot);
        bot[method] = (...args) => send(...args).catch((error) => logger.warn(`Telegram ${method} failed: ${error.message}`));
    }
    bot.on('polling_error', (error) => logger.warn(`Telegram polling failed: ${error.message}`));
    logger.success('Telegram Bot Service Initialized');

    // Set persistent commands menu
    bot.setMyCommands([
        { command: 'start', description: 'Link account or reset bot' },
        { command: 'modules', description: 'View and use your voice modules' },
        { command: 'account', description: 'Check your linking status' },
        { command: 'help', description: 'Standard usage guide' }
    ]);

    // --- COMMAND HANDLERS ---

    bot.onText(/\/start (.+)/, async (msg, match) => {
        const chatId = msg.chat.id;
        const linkingCode = match[1];
        try {
            const user = await User.findOne({
                'telegram.linkingCode.code': linkingCode,
                'telegram.linkingCode.expiresAt': { $gt: new Date() }
            });
            if (!user) return bot.sendMessage(chatId, 'Invalid or expired linking code.');

            await User.updateMany(
                { 'telegram.chatId': chatId.toString() },
                { $unset: { 'telegram.chatId': "" } }
            );

            user.telegram.chatId = chatId.toString();
            user.telegram.linkingCode = undefined;
            await user.save();
            bot.sendMessage(chatId, `SUCCESS: Account linked to ${user.email}. Use the menu below to navigate.`, {
                reply_markup: mainMenuKeyboard
            });
        } catch (error) {
            logger.error('Bot Link Error:', error);
            bot.sendMessage(chatId, 'ERROR: Link failed. Please check your code.');
        }
    });

    bot.onText(/\/start$/, (msg) => {
        bot.sendMessage(msg.chat.id, 'Vok.AI TERMINAL v1.0\n\nLink your account via the dashboard to access voice modules.\nUse navigation buttons below for quick access.', {
            reply_markup: mainMenuKeyboard
        });
    });

    bot.onText(/\/logout/, (msg) => handleLogout(msg.chat.id));
    bot.onText(/\/modules/, (msg) => handleModules(msg.chat.id));
    bot.onText(/\/account/, (msg) => handleAccount(msg.chat.id));
    bot.onText(/\/help/, (msg) => handleHelp(msg.chat.id));

    // --- MESSAGE DECISION TREE ---

    bot.on('message', async (msg) => {
        const chatId = msg.chat.id;
        const text = msg.text?.toUpperCase();

        if (!text || msg.text.startsWith('/')) return;

        const state = userStates[chatId];

        // Handle Main Menu Buttons
        if (text === 'MODULES') return handleModules(chatId);
        if (text === 'ACCOUNT') return handleAccount(chatId);
        if (text === 'HELP') return handleHelp(chatId);
        if (text === 'CANCEL') {
            delete userStates[chatId];
            return sendMainMenu(chatId, 'ACTION: CANCELLED. Returning to main menu.');
        }

        // Sequential Call Flow Validation
        if (state) {
            if (state.step === 'AWAITING_NAME') {
                state.name = msg.text.trim();
                state.step = 'AWAITING_PHONE';
                return bot.sendMessage(chatId, `NAME: ${state.name}\n\nINPUT: Please provide the phone number.\n(Default is +91 India if not provided)`, {
                    reply_markup: {
                        keyboard: [[{ text: 'CANCEL' }]],
                        resize_keyboard: true,
                        one_time_keyboard: true
                    }
                });
            } else if (state.step === 'AWAITING_PHONE') {
                const phone = formatPhoneNumber(msg.text.trim());
                if (!phone) {
                    return bot.sendMessage(chatId, 'ERROR: Invalid phone format. Please enter a valid 10-digit number (defaults to +91) or include your specific country code.', {
                        reply_markup: { keyboard: [[{ text: 'CANCEL' }]], resize_keyboard: true }
                    });
                }

                state.phone = phone;
                state.step = 'AWAITING_VOICE';
                return bot.sendMessage(chatId, `DESTINATION: ${state.phone}\n\nSELECT: Choose an AI Voice Profile:`, {
                    reply_markup: {
                        inline_keyboard: [
                            [{ text: 'NEERJA (Female)', callback_data: 'set_voice_NEERJA' }],
                            [{ text: 'PRABHAT (Male)', callback_data: 'set_voice_PRABHAT' }],
                            [{ text: '[ CANCEL ]', callback_data: 'cancel_flow' }]
                        ]
                    }
                });
            }
        }

        // Fallback Decision Tree
        let user;
        try {
            user = await User.findOne({ 'telegram.chatId': chatId.toString() });
        } catch (error) {
            logger.error('Bot Message Error:', error);
            return bot.sendMessage(chatId, 'ERROR: Something went wrong. Please try again.');
        }
        if (user) {
            bot.sendMessage(chatId, 'SYSTEM: UNRECOGNIZED INPUT\n\nPlease use the navigation buttons below or type /help for guidance.');
            sendMainMenu(chatId);
        } else {
            bot.sendMessage(chatId, 'SYSTEM: TERMINAL LOCKED\n\nPlease link your Vok.AI account to proceed.\nUse /start <linking_code> to begin.');
        }
    });

    // --- CALLBACK QUERIES ---

    bot.on('callback_query', async (query) => {
        const chatId = query.message.chat.id;
        const data = query.data;
        try {
            if (data.startsWith('view_mod_')) {
                const moduleId = data.split('_')[2];
                const owner = await User.findOne({ 'telegram.chatId': chatId.toString() });
                const module = owner && await Module.findOne({ _id: moduleId, userId: owner._id, isDeleted: false });
                if (!module) return bot.answerCallbackQuery(query.id, { text: 'ERROR: Not found' });
                bot.editMessageText(`MODULE: ${module.name.toUpperCase()}\nTYPE: ${module.type.toUpperCase()}`, {
                    chat_id: chatId,
                    message_id: query.message.message_id,
                    reply_markup: {
                        inline_keyboard: [
                            [{ text: '[ START CALL ]', callback_data: `start_call_init_${moduleId}` }],
                            [{ text: '[ BACK TO LIST ]', callback_data: 'list_modules' }]
                        ]
                    }
                });
            }

            if (data === 'list_modules') {
                const user = await User.findOne({ 'telegram.chatId': chatId.toString() });
                if (!user) return bot.answerCallbackQuery(query.id, { text: 'Link your account first' });
                const modules = await Module.find({ userId: user._id, isDeleted: false });
                const buttons = modules.map(m => ([{ text: `[${m.name.toUpperCase()}]`, callback_data: `view_mod_${m._id}` }]));
                bot.editMessageText('SELECT MODULE:', {
                    chat_id: chatId, message_id: query.message.message_id,
                    reply_markup: { inline_keyboard: buttons }
                });
            }

            if (data.startsWith('start_call_init_')) {
                userStates[chatId] = { step: 'AWAITING_NAME', moduleId: data.split('_')[3] };
                bot.sendMessage(chatId, 'INITIATING CALL SEQUENCE\n---\nINPUT: Please enter the Customer Name.', {
                    reply_markup: {
                        keyboard: [[{ text: 'CANCEL' }]],
                        resize_keyboard: true,
                        one_time_keyboard: true
                    }
                });
            }

            if (data === 'cancel_flow') {
                delete userStates[chatId];
                bot.editMessageText('ACTION: TERMINATED', { chat_id: chatId, message_id: query.message.message_id });
                bot.sendMessage(chatId, 'Returning to main menu.', { reply_markup: mainMenuKeyboard });
            }

            if (data.startsWith('set_voice_')) {
                const state = userStates[chatId];
                if (!state) return bot.answerCallbackQuery(query.id, { text: 'ERROR: Session Expired' });
                state.voice = data.split('_')[2];
                state.step = 'AWAITING_LANG';
                bot.editMessageText(`VOICE: ${state.voice}\n\nSELECT: Choose Language:`, {
                    chat_id: chatId, message_id: query.message.message_id,
                    reply_markup: { inline_keyboard: [[{ text: 'ENGLISH', callback_data: 'set_lang_english' }, { text: 'HINDI', callback_data: 'set_lang_hindi' }]] }
                });
            }

            if (data.startsWith('set_lang_')) {
                const state = userStates[chatId];
                if (!state) return bot.answerCallbackQuery(query.id, { text: 'ERROR: Session Expired' });
                state.lang = data.split('_')[2];
                bot.editMessageText('SYSTEM: INITIATING_CALL...', { chat_id: chatId, message_id: query.message.message_id });
                delete userStates[chatId]; // first, so a double tap cannot call twice
                await triggerCall(chatId, state);
            }
            bot.answerCallbackQuery(query.id);
        } catch (e) {
            logger.error('Bot Callback Query Error:', e);
            bot.answerCallbackQuery(query.id, { text: 'ERROR: Please try again' });
        }
    });

    // --- HELPER HANDLERS ---

    async function handleLogout(chatId) {
        try {
            const res = await User.updateMany(
                { 'telegram.chatId': chatId.toString() },
                { $unset: { 'telegram.chatId': "" } }
            );
            if (res.modifiedCount > 0) {
                bot.sendMessage(chatId, 'SUCCESS: Account unlinked. Use /start <linking_code> to connect another ID.', {
                    reply_markup: mainMenuKeyboard
                });
            } else {
                bot.sendMessage(chatId, 'NOTICE: No linked account found.', {
                    reply_markup: mainMenuKeyboard
                });
            }
        } catch (error) {
            logger.error('Bot Logout Error:', error);
            bot.sendMessage(chatId, 'ERROR: Logout process failed.');
        }
    }

    async function handleModules(chatId) {
        try {
            const user = await User.findOne({ 'telegram.chatId': chatId.toString() });
            if (!user) return bot.sendMessage(chatId, 'NOTICE: Authentication required. Link account first.');
            const modules = await Module.find({ userId: user._id, isDeleted: false });
            if (modules.length === 0) return bot.sendMessage(chatId, 'NOTICE: No voice modules found.');
            const buttons = modules.map(m => ([{ text: `[${m.name.toUpperCase()}]`, callback_data: `view_mod_${m._id}` }]));
            bot.sendMessage(chatId, 'SYSTEM: SELECT MODULE', { reply_markup: { inline_keyboard: buttons } });
        } catch (error) {
            logger.error('Bot Modules Error:', error);
            bot.sendMessage(chatId, 'ERROR: Failed to retrieve modules.');
        }
    }

    async function handleAccount(chatId) {
        try {
            const user = await User.findOne({ 'telegram.chatId': chatId.toString() });
            if (!user) return bot.sendMessage(chatId, 'STATUS: UNLINKED\n\nVisit your account settings on the web to link this bot.');
            bot.sendMessage(chatId, `STATUS: LINKED\nAccount: ${user.email}\nID: ${user._id}`);
        } catch (error) {
            bot.sendMessage(chatId, 'ERROR: Could not fetch account info.');
        }
    }

    function handleHelp(chatId) {
        const helpText = `Vok.AI BOT GUIDE\n---\n1. Link account from dashboard.\n2. Select MODULES to browse assistants.\n3. Input recipient details.\n4. Type /logout to unlink.`;
        bot.sendMessage(chatId, helpText, { reply_markup: mainMenuKeyboard });
    }
};

async function triggerCall(chatId, state) {
    try {
        const user = await User.findOne({ 'telegram.chatId': chatId.toString() });
        if (!user) throw new Error('Authentication required.');

        const language = state.lang === 'hindi' ? 'hindi' : 'english';
        const blocked = callingBlockedReason(user) || await languageBlockedReason(language);
        if (blocked) throw new Error(blocked);
        if (!await Module.exists({ _id: state.moduleId, userId: user._id, isDeleted: false })) throw new Error('Module not found');

        const call = await placeCall(state.phone, state.moduleId);
        await Call.create({
            userId: user._id,
            moduleId: state.moduleId,
            customerName: state.name,
            phoneNumber: state.phone,
            twilioCallSid: call.sid,
            webhookKey: call.webhookKey,
            status: 'initiated',
            voice: state.voice,
            language,
        });
        await User.updateOne({ _id: user._id }, { $inc: { totalCallsMade: 1 } });

        bot.sendMessage(chatId, `CALL_STATUS: INITIATED\nSID: ${call.sid}\nDEST: ${state.phone}`, {
            reply_markup: mainMenuKeyboard
        });
    } catch (e) {
        logger.error('Twilio Call Trigger Error:', e);
        bot.sendMessage(chatId, `ERROR: ${e.message}`, { reply_markup: mainMenuKeyboard });
    }
}

// Phase 4 Toolkit
export const sendUpdateByUserId = async (userId, text) => {
    try {
        const user = await User.findById(userId);
        if (user?.telegram?.chatId && bot) {
            await bot.sendMessage(user.telegram.chatId, text);
        }
    } catch (e) {
        logger.error('Bot Push Error:', e);
    }
};

export default bot;
