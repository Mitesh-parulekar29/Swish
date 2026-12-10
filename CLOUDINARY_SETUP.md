# Cloudinary setup

Swish stores profile photos, post images, and direct-message attachments on Cloudinary.
Credentials are read only by the backend. Never place them in the client `.env`.

1. Create a free account at https://cloudinary.com.
2. From the Dashboard, copy **Cloud name**, **API Key**, and **API Secret**.
3. In `server/.env` add:

   ```
   CLOUDINARY_CLOUD_NAME=your_cloud_name
   CLOUDINARY_API_KEY=your_api_key
   CLOUDINARY_API_SECRET=your_api_secret
   CLOUDINARY_FOLDER=swish
   ```

4. Restart the server. Uploads return HTTP 503 "temporarily unavailable" until all three
   credentials are set; nothing else in the app is affected.

Assets are stored under `<CLOUDINARY_FOLDER>/avatars|posts|dm/<owner id>`. Replaced avatars
and deleted posts are removed from Cloudinary automatically.

Existing images saved before this change (under `server/uploads/`) continue to display.
