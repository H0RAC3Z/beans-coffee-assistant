# Beans

Beans is a small Django coffee-ordering chat application. Signed-in users can create multiple coffee-order chats, return to previous chats, and complete one order with one or more drink items in each chat. The Bean mascot guides the conversation with text, optional speech, and a simple animated avatar.

The application owns the ordering flow and validates each order detail. Groq can interpret customer answers and draft Bean's short replies. If Groq is not configured or a response cannot be used, the app uses a fallback local coffee-order flow. 

## Table of contents

- [Quick setup](#quick-setup)
- [AI configuration](#ai-configuration)
- [Django models and database fields](#django-models-and-database-fields)
  - [`Chat`](#chat)
  - [`Order`](#order)
  - [`OrderItem`](#orderitem)
  - [`Message`](#message)
  - [Django's built-in user model](#djangos-built-in-user-model)
- [Views and routes](#views-and-routes)
  - [Important views and helpers](#important-views-and-helpers)
- [Interface files](#interface-files)
- [UX concepts in the UI](#ux-concepts-in-the-ui)
- [Glossary](#glossary)

## Quick setup

From the project root:

```sh
python3 -m venv venv
source venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

Create a project-root `.env` file and add a Groq API key by creating an account and getting an api key with `openai/gpt-oss-120b` as an allowed model by clicking settings/the gear icon, "Limits", then "Select Models"

```dotenv
GROQ_API_KEY=your_groq_api_key
```

Groq is optional; without `GROQ_API_KEY`, the local coffee-order flow still works. The Groq integration uses Python's standard-library HTTP client, so no Groq SDK is needed.

Initialize the Django database and start the development server:

```sh
python main-module/manage.py migrate
python main-module/manage.py runserver
```

Open <http://127.0.0.1:8000/> and create an account.

The default database is SQLite at `main-module/db.sqlite3`. Django's built-in authentication, sessions, and admin tables are created by `migrate` along with Beans' tables.

## AI configuration

The Groq model setting is in [`main-module/mysite/settings.py`](main-module/mysite/settings.py) as `GROQ_MODEL`. A `GROQ_MODEL` process environment variable overrides the default. The current default, `openai/gpt-oss-120b`, is a conversational model that supports the app's JSON response mode. `qwen/qwen3.8-27b` is another conversational model the app can be configured to use.

The application sends requests to Groq's OpenAI-compatible chat completions endpoint from [`main-module/myapp/views.py`](main-module/myapp/views.py). The system prompt lives at [`chatbot/SYSTEM-INSTRUCTIONS.md`](chatbot/SYSTEM-INSTRUCTIONS.md). Model replies are treated as suggestions: order steps and field validation remain in the Django application. This means the chatbot cannot be taken advantage of if the user is able to break the chatbot's guidelines.

## Django models and database fields

Application models are defined in [`main-module/myapp/models.py`](main-module/myapp/models.py). Migrations are stored in [`main-module/myapp/migrations/`](main-module/myapp/migrations/). Unless noted otherwise, Django supplies an automatic integer primary key for a model that does not declare one.

### `Chat`

One conversation owned by one Django user. Its `user` foreign key is used to scope chat history and every chat action to the signed-in owner. Deleting the user cascades to their chats.

| Field | Database attribute |
| --- | --- |
| `id` | UUID primary key, generated automatically |
| `user` | Foreign key to `AUTH_USER_MODEL`; required; `CASCADE`; reverse name `chats` |
| `title` | String, max 120 characters; default `New coffee order` |
| `title_customized` | Boolean; starts false and becomes true after the customer names the completed order |
| `created_at` | Date/time set on creation |
| `updated_at` | Date/time refreshed on save; used for newest-first chat ordering |

### `Order`

One shared order per chat, connected through a one-to-one field. It stores the pickup and customer details, conversation step, and confirmation state. Deleting a chat deletes its order and drink items.

| Field | Database attribute |
| --- | --- |
| `id` | Django-generated integer primary key |
| `chat` | One-to-one foreign key to `Chat`; required; `CASCADE`; reverse name `order` |
| `pickup_time` | String, max 80 characters; stores an ISO 8601 date-time with timezone offset; blank allowed |
| `customer_name` | String, max 80 characters; blank allowed |
| `current_step` | Positive small integer; tracks the current drink or shared-detail question |
| `current_item_index` | Positive small integer; identifies the drink item currently being collected or edited |
| `edit_return_step` | Nullable positive small integer for returning to the prior flow position after an edit |
| `edit_return_item_index` | Nullable positive small integer for restoring the active drink after an edit |
| `confirmed` | Boolean; default `False` |

### `OrderItem`

One drink configuration within an order. An order can contain multiple items, each with its own quantity and preparation choices.

| Field | Database attribute |
| --- | --- |
| `id` | Django-generated integer primary key |
| `order` | Foreign key to `Order`; required; `CASCADE`; reverse name `items` |
| `position` | Positive small integer for the item’s order in the conversation; unique within an order |
| `drink` | String, max 80 characters; blank allowed |
| `size` | String, max 20 characters; blank allowed |
| `milk_preference` | String, max 40 characters; blank allowed |
| `temperature` | String, max 20 characters; blank allowed |
| `extras` | String, max 160 characters; blank allowed |
| `quantity` | Positive small integer; nullable and blank allowed; applies only to this item |

### `Message`

One visible user or Bean message in a chat. Deleting a chat deletes its messages.

| Field | Database attribute |
| --- | --- |
| `id` | Django-generated integer primary key |
| `chat` | Foreign key to `Chat`; required; `CASCADE`; reverse name `messages` |
| `role` | String, max 8 characters; choices `bean` or `user` |
| `content` | Text |
| `created_at` | Date/time set on creation; messages are ordered oldest-first |

### Django's built-in user model

Beans uses `settings.AUTH_USER_MODEL` and Django's `UserCreationForm`; it does not define a custom user model. Django manages username, hashed password, name and email fields, account flags, login/join timestamps, groups, and permissions in its own auth tables. Chat ownership references this user model.

## Views and routes

HTTP views are in [`main-module/myapp/views.py`](main-module/myapp/views.py). Order-step definitions, validation, summary formatting, and drink-item state changes are grouped in [`main-module/myapp/order_flow.py`](main-module/myapp/order_flow.py). Routes are registered in [`main-module/mysite/urls.py`](main-module/mysite/urls.py). All Beans views require a signed-in user except `signup` and Django's built-in login view.

| Route | View | Method | Behavior |
| --- | --- | --- | --- |
| `/accounts/login/` | Django `LoginView` | GET, POST | Displays the login form, authenticates a user, and returns them to the requested page. |
| `/accounts/signup/` | `signup` | GET, POST | Displays Django's `UserCreationForm`; creates and signs in a valid new account. Signed-in users go to the chat page. |
| `/api/status` | `api_status` | GET | Returns a minimal `{"status":"ok"}` response for local status checks. |
| `/` | `chat_home` | GET | Lists only the signed-in user's chats. Selects the requested `?chat=<uuid>` or the newest chat; shows the welcome screen when none exist. |
| `/chats/new/` | `new_chat` | POST | Creates a user-owned `Chat`, its `Order`, its first empty `OrderItem`, and Bean's opening message. AJAX requests receive rendered conversation/sidebar fragments; regular form posts redirect to the new chat. |
| `/chats/<uuid>/action/` | `chat_action` | POST | Accepts JSON actions for answering, adding or removing a drink, editing, going back, or restarting. After order confirmation, asks for a chat label and saves it to the owned chat. Verifies chat ownership and returns the refreshed order and messages as JSON. |
| `/chats/<uuid>/delete/` | `delete_chat` | POST | Deletes a chat only when it belongs to the signed-in user; related order and messages cascade-delete. |
| `/accounts/logout/` | `logout_view` | POST | Ends the Django session and redirects to login. |

### Important views and helpers

The functions below are implemented in [`main-module/myapp/views.py`](main-module/myapp/views.py) and [`main-module/myapp/order_flow.py`](main-module/myapp/order_flow.py). Views are HTTP entry points; order-flow helpers implement reusable validation and state changes.

| Feature | Main implementation |
| --- | --- |
| Account creation and sign-out | `signup` creates and signs in a valid account; `logout_view` ends the session. |
| Chat history and ownership | `chat_home` lists the signed-in user's chats; `delete_chat` deletes only a chat owned by that user. |
| Starting a conversation | `new_chat` creates the `Chat`, `Order`, and first empty `OrderItem`, then adds Bean's greeting. |
| Ordering actions | `chat_action` handles answers, adding or removing drinks, editing details, going back, restarting, and order confirmation. |
| Removing a drink by text or control | `requested_drink_removal` recognizes direct text requests; `remove_order_item` deletes the item and updates the remaining positions and active step. |
| Questions and order summary | `prompt_for` selects the next question; `summary_prompt` builds the complete review shown before confirmation. |
| Input validation | `validate_answer` in `order_flow.py` validates drink details, quantities, pickup time, customer names, and the saved chat label. |
| Groq interpretation and replies | `_groq_json` sends JSON-mode requests; `_interpret_with_groq` classifies an answer for the current step; `_generate_with_groq` drafts greetings and conversational acknowledgements. |
| Chat and order response data | `_message_payload` and `_order_payload` serialize the messages, current order, progress step, and available quick choices for the browser. |

## Interface files

- [`main-module/myapp/templates/myapp/chat.html`](main-module/myapp/templates/myapp/chat.html) is the authenticated chat shell, sidebar, welcome state, voice and quick-choice toggles, and confirmation dialog.
- [`main-module/myapp/templates/myapp/conversation.html`](main-module/myapp/templates/myapp/conversation.html) renders a chat conversation, the optional quick-choice button array, and the composer; it is also returned to the browser when a new chat is created with AJAX.
- [`main-module/myapp/templates/myapp/chat_entry.html`](main-module/myapp/templates/myapp/chat_entry.html) renders one sidebar history item.
- [`main-module/myapp/static/myapp/chat.js`](main-module/myapp/static/myapp/chat.js) handles order actions, quick-answer buttons, message rendering, auto-scroll, speech, and microphone input.
- [`main-module/myapp/static/myapp/ui.js`](main-module/myapp/static/myapp/ui.js) handles voice and quick-choice preferences, AJAX chat creation, and delete confirmations.
- [`main-module/myapp/static/myapp/app.css`](main-module/myapp/static/myapp/app.css) contains the application layout and visual styles.
- [`main-module/myapp/static/myapp/bean-cute.svg`](main-module/myapp/static/myapp/bean-cute.svg) is the Bean avatar artwork.

## UX concepts in the UI

The desktop-first interface applies these UX concepts and also supports narrow screens.

| Concept | How we use it |
| --- | --- |
| User-centred, iterative design | The signed-in experience centers on completing a coffee order. Chat history stays in a stable sidebar, while the active conversation and composer occupy the main area. |
| Affordances and visible constraints | The microphone looks like a microphone, text has a separate send button, quick choices appear for supported menu options, and Add another drink and Remove drink controls appear on the order summary. Pickup uses a date/time control with a minimum time. Controls suggest their action and make input limits visible. |
| Mapping and causality | The send arrow submits the adjacent answer field. Back and Restart are separate, clearly named controls. Restart and delete use an in-app confirmation because they discard order or chat state. |
| Working memory and recognition | The order summary keeps each drink and its details visible. The progress indicator shows the current question in the dynamically sized flow so users can recognize what they have completed. |
| Fitts’ law and target size | Microphone and send targets are 44 pixels square. Controls remain available on small screens, and icon-only sidebar actions retain accessible labels and hover titles. |
| Visual perception and color | Listening and progress use text and shape as well as color. Focused controls have a visible outline, and muted text is dark enough to read. |
| Multiple input and output channels | Typing stays available beside the microphone. Recognized answers appear in an editable field before sending. Spoken pickup dates such as “tomorrow at 10:30 AM” are converted to a date and time for review, and spoken replies remain visible as chat messages. |
| Consistency and familiar conventions | Voice, send, Back, Restart, and Edit have distinct labels and consistent button treatments. Links, buttons, and inputs share keyboard focus styling. |
| Interaction flow and minimal detail | The conversation presents one active question at a time, with a compact progress cue and order summary for context. Unrelated panels stay out of the ordering screen. |
| Visibility, user control, and error prevention | Bean’s listening and speaking status is announced as a live status. Users can stop listening, go back, restart, or edit; pickup has a date/time constraint; and order details stay visible. |
| Error recovery and contextual help | The progress bar stays compact. Voice feedback shows what Bean heard and leaves it editable; when speech input is unavailable, the UI explains this and keeps text entry usable. |
| Gestalt principles | Related order fields are grouped, progress follows the question sequence, consistent styles signal related controls, contrast separates messages from the page, and Bean moves beside Bean’s latest message. |
| Evidence-based design and avoiding bias | These are design choices informed by UX concepts, not usability-test findings. They should be evaluated with users before being treated as validated. |

The order progress display is calculated from the current drink item and order step, exposes its value to assistive technology, and reaches “Order complete” when the customer confirms. On narrow screens, the sidebar becomes compact; titles remain available as accessible names and tooltips, and the log-out action remains available as an icon button.

## Glossary

| Term | Meaning |
| --- | --- |
| AJAX | A browser technique for sending or receiving data without reloading the whole page. Beans uses it to create a chat and update the conversation smoothly. |
| Django model | A Python class that describes application data and the database fields Django stores for it. |
| Groq | The external AI service that can interpret answers and draft short Bean replies. The local ordering flow remains available if Groq cannot respond. Not to be confused with Tesla's Grok AI. |
| Migration | A Django file describing a database schema change, such as creating the chat, order, or message tables. |
