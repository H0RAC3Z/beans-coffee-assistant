# Beans

Beans is a small Django coffee-ordering chat application. Signed-in users can create multiple coffee-order chats, return to previous chats, and complete one order in each chat. The Bean mascot guides the conversation with text, optional speech, and a simple animated avatar.

The application owns the ordering flow and validates each order detail. Groq can interpret customer answers and draft Bean's short replies. If Groq is not configured or a response cannot be used, the app continues with its local coffee-order flow. Orders are prototypes: no café receives an order and payment is simulated as pay at pickup.

## Quick setup

From the project root:

```sh
python3 -m venv venv
source venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

Create a project-root `.env` file and add a Groq API key:

```dotenv
GROQ_API_KEY=your_groq_api_key
```

Groq is optional; without `GROQ_API_KEY`, the local coffee-order flow still works. The app also accepts the key from the process environment. `GROQ_MODEL` defaults to `openai/gpt-oss-120b`. The Groq integration uses Python's standard-library HTTP client, so no Groq SDK is needed.

Initialize the Django database and start the development server:

```sh
python main-module/manage.py migrate
python main-module/manage.py runserver
```

Open <http://127.0.0.1:8000/> and create an account. Optionally create a Django admin account with `python main-module/manage.py createsuperuser`.

The default database is SQLite at `main-module/db.sqlite3`. Django's built-in authentication, sessions, and admin tables are created by `migrate` along with Beans' tables.

## AI configuration

The Groq model setting is in [`main-module/mysite/settings.py`](main-module/mysite/settings.py) as `GROQ_MODEL`. A `GROQ_MODEL` process environment variable overrides the default. The current default, `openai/gpt-oss-120b`, is a conversational model that supports the app's JSON response mode. `qwen/qwen3.8-27b` is another conversational model the app can be configured to use.

The application sends requests to Groq's OpenAI-compatible chat completions endpoint from [`main-module/myapp/views.py`](main-module/myapp/views.py). The system prompt lives at [`chatbot/SYSTEM-INSTRUCTIONS.md`](chatbot/SYSTEM-INSTRUCTIONS.md). The app reads and sends it as the system message together with task-specific instructions. Model replies are treated as suggestions: order steps and field validation remain in the Django application.

## Django models and database fields

Application models are defined in [`main-module/myapp/models.py`](main-module/myapp/models.py). Migrations are stored in [`main-module/myapp/migrations/`](main-module/myapp/migrations/). Unless noted otherwise, Django supplies an automatic integer primary key for a model that does not declare one.

### `Chat`

One conversation owned by one Django user. Its `user` foreign key is used to scope chat history and every chat action to the signed-in owner. Deleting the user cascades to their chats.

| Field | Database attribute |
| --- | --- |
| `id` | UUID primary key, generated automatically |
| `user` | Foreign key to `AUTH_USER_MODEL`; required; `CASCADE`; reverse name `chats` |
| `title` | String, max 120 characters; default `New coffee order` |
| `created_at` | Date/time set on creation |
| `updated_at` | Date/time refreshed on save; used for newest-first chat ordering |

### `Order`

One order per chat, connected through a one-to-one field. Deleting a chat deletes its order.

| Field | Database attribute |
| --- | --- |
| `id` | Django-generated integer primary key |
| `chat` | One-to-one foreign key to `Chat`; required; `CASCADE`; reverse name `order` |
| `drink` | String, max 80 characters; blank allowed |
| `size` | String, max 20 characters; blank allowed |
| `milk_preference` | String, max 40 characters; blank allowed |
| `temperature` | String, max 20 characters; blank allowed |
| `extras` | String, max 160 characters; blank allowed |
| `quantity` | Positive small integer; nullable and blank allowed |
| `pickup_time` | String, max 80 characters; stores an ISO 8601 date-time with timezone offset; blank allowed |
| `customer_name` | String, max 80 characters; blank allowed |
| `current_step` | Positive small integer; default `0` |
| `edit_return_step` | Nullable positive small integer for returning to the summary after an edit |
| `confirmed` | Boolean; default `False` |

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

HTTP views are in [`main-module/myapp/views.py`](main-module/myapp/views.py). Routes are registered in [`main-module/mysite/urls.py`](main-module/mysite/urls.py). All Beans views require a signed-in user except `signup` and Django's built-in login view.

| Route | View | Method | Behavior |
| --- | --- | --- | --- |
| `/accounts/login/` | Django `LoginView` | GET, POST | Displays the login form, authenticates a user, and returns them to the requested page. |
| `/accounts/signup/` | `signup` | GET, POST | Displays Django's `UserCreationForm`; creates and signs in a valid new account. Signed-in users go to the chat page. |
| `/` | `chat_home` | GET | Lists only the signed-in user's chats. Selects the requested `?chat=<uuid>` or the newest chat; shows the welcome screen when none exist. |
| `/chats/new/` | `new_chat` | POST | Creates a user-owned `Chat`, its `Order`, and Bean's opening message. AJAX requests receive rendered conversation/sidebar fragments; regular form posts redirect to the new chat. |
| `/chats/<uuid>/action/` | `chat_action` | POST | Accepts JSON actions for answering, editing, going back, or restarting. Verifies chat ownership, updates the order and messages, and returns the refreshed conversation as JSON. |
| `/chats/<uuid>/delete/` | `delete_chat` | POST | Deletes a chat only when it belongs to the signed-in user; related order and messages cascade-delete. |
| `/accounts/logout/` | `logout_view` | POST | Ends the Django session and redirects to login. |

### Order and model helpers

These functions support the views and are not separate HTTP endpoints:

- `_validate_answer` checks the current field against the supported menu, quantity, pickup-time, and name-format rules.
- `_groq_json` loads the system prompt, sends a JSON-mode Groq request, and logs safe error details before returning `None` on failure.
- `_interpret_with_groq` classifies a customer answer for the current step and asks Groq for a short reply.
- `_generate_with_groq` drafts a short greeting or conversational lead-in.
- `_reply_lead` and `_reply_with_prompt` constrain the generated copy and append app-controlled questions.
- `_conversation_context`, `_message_payload`, and `_order_payload` prepare recent conversation, message, and order data for Groq or the browser.

## Interface files

- [`main-module/myapp/templates/myapp/chat.html`](main-module/myapp/templates/myapp/chat.html) is the authenticated chat shell, sidebar, welcome state, voice toggle, and confirmation dialog.
- [`main-module/myapp/templates/myapp/conversation.html`](main-module/myapp/templates/myapp/conversation.html) renders a chat conversation and composer; it is also returned to the browser when a new chat is created with AJAX.
- [`main-module/myapp/templates/myapp/chat_entry.html`](main-module/myapp/templates/myapp/chat_entry.html) renders one sidebar history item.
- [`main-module/myapp/static/myapp/chat.js`](main-module/myapp/static/myapp/chat.js) handles order actions, message rendering, auto-scroll, speech, and microphone input.
- [`main-module/myapp/static/myapp/ui.js`](main-module/myapp/static/myapp/ui.js) handles the voice preference, AJAX chat creation, and delete confirmations.
- [`main-module/myapp/static/myapp/app.css`](main-module/myapp/static/myapp/app.css) contains the application layout and visual styles.
- [`main-module/myapp/static/myapp/bean-cute.svg`](main-module/myapp/static/myapp/bean-cute.svg) is the Bean avatar artwork.
