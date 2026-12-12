# Older public projects

[Public repository guide](repository-guide.md) · [Portfolio walkthrough](architecture-guide.md)

These are independent snapshots. No project on this page is required to
build Portfolio or run Long Haul. Follow a source link to inspect a project
on GitHub. To try a command, clone **only** the named repository and start
in its root. For example, with Python 3 available, try this small exercise.

```sh
git clone https://github.com/pH34r-pH/Codeforces.git
cd Codeforces
echo 8 | python 4A.py
echo 2 | python 4A.py
```

The answers are `YES` and `NO`. Both inputs are even, but only the first
can be split into two positive even numbers.

## Small programs with checkable results

| Repository | Entry point | What to look for |
| --- | --- | --- |
| [Codeforces](https://github.com/pH34r-pH/Codeforces) | Start with [4A.py](https://github.com/pH34r-pH/Codeforces/blob/master/4A.py) and the inputs above. | One program per problem. Supply input on standard input. |
| [projectEuler](https://github.com/pH34r-pH/projectEuler) | Open [solvers.sln](https://github.com/pH34r-pH/projectEuler/blob/master/solvers/solvers.sln) in Visual Studio with the .NET Framework 4.6.1 targeting pack. Run the console project and enter `1`. | The driver dispatches to `P1` in [Problems.cs](https://github.com/pH34r-pH/projectEuler/blob/master/solvers/solvers/Problems.cs). Expect `Sum: 233168`. Some later solutions read files relative to the build directory. |
| [Classwork](https://github.com/pH34r-pH/Classwork) | In [BufferDriver](https://github.com/pH34r-pH/Classwork/tree/master/BufferDriver) on Linux, use `make circ_buffer_test` then `./bin/CircularBufferTest`. You need Make, GCC and static C libraries. | Five user-space test functions cover clearing, size, queue order and capacity. Expect `All Circular Buffer tests passed.` The default Make target builds a kernel module, which this exercise does not require. |
| [WorldBuilding](https://github.com/pH34r-pH/WorldBuilding) | Open [WeatherSimulator.sln](https://github.com/pH34r-pH/WorldBuilding/blob/master/WeatherSimulator.sln) with the .NET Framework 4.5.2 targeting pack. Run the console project. | [Simulator.cs](https://github.com/pH34r-pH/WorldBuilding/blob/master/WeatherSimulator/Simulator.cs) prints a fictional world's distance, area and light assumptions. Follow `World.CreateReality` to see where the geometry prototype stops. |

## Source tours

These examples depend on old host applications, data conventions or hardware.
The tours below work from the text alone.

### Algorithms and coursework

- **[ArtificialIntelligence](https://github.com/pH34r-pH/ArtificialIntelligence)**.
  Read the initial state and goal in `test/0` at the end of
  [the Prolog planner](https://github.com/pH34r-pH/ArtificialIntelligence/blob/master/Prolog/planner.pl).
  Follow `go/2` into `plan/4` and compare each move's preconditions with
  the additions and deletions. [utils.pl](https://github.com/pH34r-pH/ArtificialIntelligence/blob/master/Prolog/utils.pl)
  provides the list and set operations.
- **[RobotVision](https://github.com/pH34r-pH/RobotVision)**.
  Compare the two edge masks in [sobel.c](https://github.com/pH34r-pH/RobotVision/blob/master/ExampleCode/sobel.c).
  Trace one pixel through the horizontal and vertical sums. The example
  assumes a fixed 256 by 256 buffer. Check dimensions and headers before
  treating any file under [Input](https://github.com/pH34r-pH/RobotVision/tree/master/Input)
  as raw pixels.
- **[BMPEncrypt](https://github.com/pH34r-pH/BMPEncrypt)**.
  Read [Basic.c](https://github.com/pH34r-pH/BMPEncrypt/blob/master/Basic.c)
  from its `data.txt` lookup to its file writes. This is an old bitmap
  exercise with fixed-size buffers. Keep private data out of it.

### Desktop and external integrations

- **[Texcel](https://github.com/pH34r-pH/Texcel)**.
  Inspect [the console parser](https://github.com/pH34r-pH/Texcel/blob/master/Texcel/Texcel/Texcel.cs)
  to see how text records map to worksheets. Compare its assumed file
  layout with yours before considering a port. It depends on desktop Excel
  automation and a particular input format.
- **[GroovePlugin](https://github.com/pH34r-pH/GroovePlugin)**.
  Start in [GroovePlugin.cs](https://github.com/pH34r-pH/GroovePlugin/blob/master/GrooveMusicPlugin/GroovePlugin.cs)
  with the measure types. Follow `Update` and the string returned to the
  Rainmeter host. The source describes a plugin interface, with no standalone
  player to launch.
- **[TwitterAnalytics](https://github.com/pH34r-pH/TwitterAnalytics)**.
  [main.py](https://github.com/pH34r-pH/TwitterAnalytics/blob/master/main.py)
  shows a client constructor and [keys-template.py](https://github.com/pH34r-pH/TwitterAnalytics/blob/master/keys-template.py)
  shows the interface it expects. Reading these files requires no credentials.
  There is no completed query or analytics report to run.
- **[NullSector](https://github.com/pH34r-pH/NullSector)**.
  Open the [Arduino sketch](https://github.com/pH34r-pH/NullSector/blob/master/Arduino/ServoController/ServoController.ino)
  as text and trace the division between setup and the main loop. The
  repository records an early four-legged robot project. The walkthrough
  requires no connected device.
- **[FromTheDepths](https://github.com/pH34r-pH/FromTheDepths)**.
  Inspect the repository's file history and license for the original
  game scripting experiment. It contains one Lua source file and the
  license, with no standalone launcher or test suite.

## Retired and description-only entries

| Repository | Available material |
| --- | --- |
| [hermes-lite](https://github.com/pH34r-pH/hermes-lite) | Read the retirement notice first. Use the [commit history](https://github.com/pH34r-pH/hermes-lite/commits/main/) for historical context only. The maintainer explicitly retired the fork. Do not install it as a dependency or deployment target. |
| [AdventOfCode2018](https://github.com/pH34r-pH/AdventOfCode2018) | The [README](https://github.com/pH34r-pH/AdventOfCode2018/blob/master/README.md) describes the planned collection. There are no checked-in solutions on the default branch. |
| [HarbinRally](https://github.com/pH34r-pH/HarbinRally) | The [README](https://github.com/pH34r-pH/HarbinRally/blob/master/README.md) identifies a website project. There are no site files or build instructions on the default branch. |
