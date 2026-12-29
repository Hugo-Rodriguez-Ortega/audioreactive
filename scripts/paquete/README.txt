AUDIO REACTIVE — test package
=============================

An audio-reactive visual tool: load a song, stack layers (images, video, text,
shapes, effects) that react to the sound and export an image or a video.
Everything runs on your computer, with NO internet: nothing is uploaded.

The interface is in English; switch to Spanish with the selector at the top.

Version: __VERSION__


REQUIREMENTS
------------
- A Mac.
- Google Chrome (Safari and Firefox will not do: they lack things it uses).
- python3 or node. Almost every Mac already has python3; if not, the Terminal
  will say so and you only need to run:   xcode-select --install


INSTALL AND START (in the Terminal)
-----------------------------------
1. Move audioreactive.zip wherever you like (your user folder, for instance)
   and in the Terminal:

     cd ~                       # or the folder holding the zip
     unzip audioreactive.zip
     xattr -dr com.apple.quarantine audioreactive

   (The xattr line removes the "downloaded from the internet" mark, so that
   macOS does not block the start.)

2. Start:

     bash audioreactive/ARRANCAR.command

   Chrome opens on http://localhost:5173. Keep the Terminal window open while
   you use it. To close: Ctrl+C in the Terminal. If another program is using
   that port, the Terminal says so and nothing opens: your projects belong to
   that address.

   Next time step 2 is enough (or double-click ARRANCAR.command).


GOOD TO KNOW
------------
- Projects are stored inside Chrome (in this browser and on this port). If you
  clear browsing data, they are gone. To keep one for good: Projects panel ->
  export to an .arproj file.
- Instrument separation (stems: vocals, drums, bass, other) and the depth map
  of photos and video use AI models that ship inside this package. The first
  time they take a few seconds to load; separating a whole song can take a
  couple of minutes.
- If something fails: in Chrome open View > Developer > JavaScript Console,
  take a screenshot of the errors in red and send it to Hugo, along with what
  you were doing.
- Quick browser check: http://localhost:5173/diagnostico.html


WHAT IS INSIDE
--------------
  ARRANCAR.command   the launcher
  app/               the compiled application, with the models
  .servidor/         the local server (Python and Node, no dependencies)
