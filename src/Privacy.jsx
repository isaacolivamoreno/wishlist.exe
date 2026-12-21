import React, { useEffect } from "react";
import { Brand, Button, WindowBar } from "./ui.jsx";
import { ArrowLeft } from "lucide-react";

export default function Privacy({ navigate }) {
  useEffect(() => {
    document.title = "Privacy Policy | wishlist.exe";
    return () => { document.title = "wishlist.exe | Personal wishlists"; };
  }, []);
  return <>
    <header className="site-header">
      <Brand navigate={navigate}/>
      <Button variant="quiet" onClick={()=>navigate("/")}><ArrowLeft size={16}/> Home</Button>
    </header>
    <main className="group-page">
      <section className="window-panel">
        <WindowBar title="Privacy Policy" as="h1"/>
        <div className="privacy-body">
          <p className="field-hint">Effective December 20, 2026</p>
          <p>wishlist.exe is a service operated by Isaac Oliva-Moreno for creating personal wishlists and sharing gift ideas with friends and family. This policy explains how the service handles your information and how you can manage it.</p>

          <h2>Information we collect</h2>
          <p>We store the information you enter when creating a wishlist or joining a group, including your chosen name, group membership and wishlist link. You can start a personal draft and answer the quick questionnaire before creating an account. Reusable accounts also store a username, a hashed password and a hashed recovery code. We store the gifts, preferences, photos, colors, interests and other details you choose to add, along with account and group creation dates.</p>
          <p>You can browse published wishlists and reserve gifts without creating an account. A reservation uses a random browser identifier. We may process connection information such as IP addresses to deliver the site, detect abuse and limit excessive requests.</p>

          <h2>How we use information</h2>
          <p>We use your information to operate the service, personalize and display your wishlist, manage group membership, prevent duplicate gift reservations, protect accounts and respond to support or privacy requests. If you request product details from a store link, our server may visit that public product page to retrieve information and its photo.</p>
          <p>wishlist.exe has no advertising or payment processing and does not sell personal information.</p>

          <h2>Public wishlists and gift claims</h2>
          <p>Anyone who finds your group or published wishlist can see the name, gift ideas, answers, images and inspiration you choose to share. Group members' chosen names are visible on published group lists. Please keep home addresses, financial details and other sensitive information off public pages.</p>
          <p>Gift-givers can see whether an item has been reserved. A reservation does not require a name or email address, and the recipient does not receive a notification. Owners view their own lists in Surprise Mode with reservations hidden.</p>

          <h2>Secret Santa</h2>
          <p>Group organizers can set up a gift exchange, choose exclusions and share a budget, deadline and note. We store each assignment so the participant can privately reveal their own recipient using their wishlist session. The group organizer can see the participants and exclusions and reset the draw. Resetting clears previous assignments. If a participant leaves the group, deletes their account or unpublishes their wishlist, the draw must be resolved before recipients are shown again.</p>

          <h2>White Elephant</h2>
          <p>White Elephant games store the organizer’s rules, player names, drawn numbers, turns and gift descriptions. These game details are visible to anyone who opens the group or game link. The organizer can record moves for guests and reset or remove the game. A participant’s wishlist session allows them to take their own turn. Gift details are cleared when the game is reset. The player roster stays saved until the organizer edits or removes it.</p>

          <h2>Pinterest Beta</h2>
          <p>Connecting Pinterest is optional and requires authorization through Pinterest's own sign-in and consent screen. We request read-only access to boards and Pins through the boards:read and pins:read permissions. The picker loads public boards associated with the authorized Pinterest account, including public collaborative boards available to that account. It reads Pin titles, descriptions, images and available color information to help the user browse inspiration and identify gift ideas. If a selected Pin has no color information, we may temporarily sample its public thumbnail to preview a matching color.</p>
          <p>During connected browsing, Pinterest access tokens are held in server memory for up to one hour. We do not collect Pinterest passwords or keep refresh tokens. Board and Pin results and sampled colors are loaded on request and kept temporarily during the browsing session. Thumbnail bytes are processed in memory for the preview. The read-only beta lets you explore Pins and see suggested categories and colors. You can also manually enter public Pin links with your own descriptions.</p>
          <p>We are seeking Pinterest's approval for optional imports of explicitly selected public Pins into shared moodboards and gift ideas. This feature requires approval before activation. If enabled, we would save the selected Pin ID, image URL, available color information and caption, and the wishlist owner could choose to share them or apply a suggested palette. The Pins would link back to Pinterest. You can remove saved references from your wishlist.</p>
          <p>Disconnecting Pinterest in the editor ends the connection in wishlist.exe and clears its active access token and browsing results. You can also manage or revoke the app's access through your Pinterest account settings. Pinterest and its image service may receive connection information when you connect, open a Pin or view a Pin image. Their handling of that information is described in the <a href="https://policy.pinterest.com/en/privacy-policy" target="_blank" rel="noopener noreferrer">Pinterest Privacy Policy</a>.</p>

          <h2>Cookies and browser storage</h2>
          <p>We use essential cookies to keep you signed in and allow you to release your own gift reservation. Account sessions last up to 30 days, personal draft sessions last up to seven days, and group-only editing sessions and reservation cookies can last up to one year. Browser storage remembers the theme you select, your Surprise Mode preferences and pending group joins. Clearing cookies may prevent you from returning to a draft, editing a group-only wishlist or undoing a reservation.</p>

          <h2>Service providers and security</h2>
          <p>The app stores its database on our hosted server and uses HTTPS, hashed account credentials and access controls. Cloudflare helps deliver and protect the website and may process technical connection information. Pinterest and external shopping sites have their own privacy practices. We may disclose information when legally required or to protect the service and its users.</p>

          <h2>Your choices, retention and deletion</h2>
          <p>We keep wishlist information while your wishlist or account exists. Personal drafts are private until you create an account and publish them. Drafts expire after seven days and are removed from the active database during routine cleanup. You can edit or remove content, leave groups, unpublish your wishlist or delete your account from the editor. Deleting an account removes its associated wishlist, saved photos, sessions and group memberships from the active database. Copies may remain in backups, if any exist. You can release a reservation from the browser that made it.</p>
          <p>To request access to, correction of, export or deletion of your personal information, email us using the contact below. We may need to verify that you own the relevant wishlist before fulfilling a request. If you have questions about your privacy rights or wish to withdraw optional consent, you can contact us at any time.</p>

          <h2>Children's privacy</h2>
          <p>wishlist.exe is intended for people aged 13 and older. Please contact us if you believe a child under 13 has provided personal information so we can address it.</p>

          <h2>Contact and changes</h2>
          <p>For privacy questions and data deletion requests, contact Isaac Oliva-Moreno at <a href="mailto:isaacolivamoreno@gmail.com">isaacolivamoreno@gmail.com</a>. We will update this page and its effective date when our privacy practices change.</p>
        </div>
      </section>
    </main>
  </>;
}
