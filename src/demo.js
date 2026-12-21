import { defaultProfile, defaultTheme, defaultItem } from "../shared/model.js";

export const demoList = {
  slug: "example", published: true, onboarded: true,
  theme: { ...defaultTheme },
  profile: {
    ...defaultProfile,
    displayName: "Irene",
    title: "Irene's little wishlist",
    occasion: "Birthday",
    bio: "I love slow mornings, being outside and finding things with a little character. The smallest thoughtful gifts are always my favorite.",
    drink: "Coffee",
    food: "Dark chocolate, good pastries and anything citrus.",
    hobbies: ["Coffee & tea", "Reading", "Art & crafts", "Outdoors"],
    giftTypes: ["Practical things", "Experiences", "Handmade gifts"],
    favorites: "Independent bookstores, local coffee shops and small ceramic studios.",
    styleNotes: "Earthy colors, warm wood, linen and things that are made to last.",
    wants: "A cozy reading corner and more time outdoors.",
    avoid: "Strong fragrances and anything that takes up too much space.",
    sizes: "Usually a medium in oversized tops.",
    favoriteColors:["#63623c","#645851","#978b78","#d2ccc4","#595755","#73947d"],
    mood: [
      { image: "/demo/mood/olive-tee.jpg", pin:{id:"1151795673476737651",image:"",color:""}, caption: "Olive and charcoal" },
      { image: "/demo/mood/lounge-chair.jpg", pin:{id:"1151795673471050328",image:"",color:""}, caption: "Warm wood and leather" },
      { image: "/demo/mood/linen-pouch.jpg", pin:{id:"1151795673467627542",image:"",color:""}, caption: "Handmade textures" },
      { image: "/demo/mood/knit.jpg", pin:{id:"1151795673467144679",image:"",color:""}, caption: "Visible mending" },
    ],
  },
  items: [
    { ...defaultItem, id: "sample-1", name: "A cold brew coffee maker", kind: "Specific item", category: "Food & drink", price: 25.50, budget: "mid", description: "For quiet mornings and iced coffee at home.", image: "/demo/cold-brew.jpg", priority: true, claimed: false, url: "https://globalhario.com/" },
    { ...defaultItem, id: "sample-2", name: "A book you loved", category: "Books & music", description: "Pick something that made you think of me. Bonus points for a note inside.", budget: "low", claimed: false },
    { ...defaultItem, id: "sample-3", name: "Ceramic coffee mugs", category: "Home & living", kind: "Specific item", price: 80, budget: "high", image: "/demo/mugs.jpg", description: "Useful, a little special, and perfect for slow mornings.", claimed: true, url: "https://fellowproducts.com/" },
    { ...defaultItem, id: "sample-4", name: "A pottery class together", category: "Experiences", kind: "Experience", budget: "high", description: "Making something by hand would be such a sweet way to spend an afternoon.", claimed: false },
    { ...defaultItem, id: "sample-5", name: "Beans from a neighborhood roaster", category: "Food & drink", budget: "low", description: "Any light or medium roast.", claimed: false },
    { ...defaultItem, id: "sample-6", name: "A little picnic adventure", category: "Experiences", kind: "Experience", budget: "any", description: "A walk somewhere new and lunch outside.", claimed: false },
  ],
};
