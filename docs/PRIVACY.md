# Privacy principles

- All configuration and session state stay in `chrome.storage.local`.
- AntiLeak sends no analytics, crash reports, external API calls, or remote font and asset requests.
- The manifest asks only for the MV3 permissions needed for tab and window management, origin monitoring, and user-initiated tab capture.
- Unclassified and newly opened tabs default to private and blocked until you allow them.
- AntiLeak checks URLs only to compare exact origins. It never reads page DOM contents.